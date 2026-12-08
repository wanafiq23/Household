import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { convertQuantity, normalUnit } from "../src/lib/units";
import {
  categoryIds,
  groupByCategory,
  guessCategory,
} from "../src/lib/categories";
import {
  groceryItemSchema,
  groceryTotal,
  unitPriceFromTotal,
} from "../src/lib/grocery";

test("categories are guessed from English and Malay names and grouped in shop order", () => {
  for (const [name, category] of [
    ["Fresh milk", "dairy"],
    ["Ayam", "meat"],
    ["Frozen chicken", "frozen"],
    ["Coconut milk", "pantry"],
    ["Dish soap", "household"],
    ["Bawang merah", "produce"],
    ["Orange juice", "drinks"],
    ["Price tags", "other"],
  ])
    assert.equal(guessCategory(name), category, name);
  assert.deepEqual(
    groupByCategory([
      { category: undefined },
      { category: "meat" },
      { category: "unknown" },
      { category: "produce" },
    ]).map((g) => [g.id, g.items.length]),
    [
      ["produce", 1],
      ["meat", 1],
      ["other", 2],
    ],
  );
  const item = {
    name: "Rice",
    quantity: 1,
    unit: "kg",
    request_id: crypto.randomUUID(),
  };
  assert.equal(groceryItemSchema.parse(item).category, undefined);
  assert.equal(
    groceryItemSchema.safeParse({ ...item, category: "cars" }).success,
    false,
  );
});

test("a total paid is recorded exactly for awkward quantities", () => {
  for (const total of [1, 10, 1890, 99999, 100000000])
    for (const quantity of [0.001, 0.333, 1.2, 3, 7, 997, 999999])
      assert.equal(
        groceryTotal(quantity, unitPriceFromTotal(total, quantity)),
        total,
        `${total} / ${quantity}`,
      );
});

test("units, basket, undo, categories and membership", async (t) => {
  const db = new PGlite();
  const [owner, member, outsider] = [1, 2, 3].map(() => crypto.randomUUID());
  const [home, other] = [1, 2].map(() => crypto.randomUUID());
  const scalar = async (sql: string, args: unknown[] = []) =>
    Object.values(
      (await db.query<Record<string, unknown>>(sql, args)).rows[0] ?? {},
    )[0];
  const as = async (user: string) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      user,
    ]);
    await db.exec("set role authenticated");
  };
  const add = async (quantity: number, unit: string, category?: string) =>
    String(
      await scalar(
        "select public.save_grocery_item_with_category($1,null,null,'Item',$2,$3,'active',$4,'',$5)",
        [home, quantity, unit, crypto.randomUUID(), category ?? null],
      ),
    );
  const item = async (id: string) => {
    const row = (
      await db.query<Record<string, unknown>>(
        "select * from public.grocery_list_items where id=$1",
        [id],
      )
    ).rows[0];
    return { ...row, quantity: Number(row.quantity) } as {
      quantity: number;
      status: string;
      in_basket: boolean;
      category: string;
      version: number;
      deleted_at: unknown;
    };
  };
  const buy = async (
    shopping: string,
    quantity: number,
    unit: string,
    edit?: { id: string; version: number },
  ) =>
    String(
      await scalar(
        "select public.save_grocery_purchase($1,$2,$3,'Item',$4,$5,100,(now() at time zone 'Asia/Kuala_Lumpur')::date,$6,$7)",
        [
          home,
          edit?.id ?? null,
          edit?.version ?? null,
          quantity,
          unit,
          shopping,
          crypto.randomUUID(),
        ],
      ),
    );
  const drop = (id: string, version: number) =>
    scalar("select public.delete_grocery_purchase($1,$2,$3)", [
      home,
      id,
      version,
    ]);
  const undo = (id: string) =>
    scalar("select public.restore_grocery_purchase($1,$2)", [home, id]);
  const tick = (id: string, value = true) =>
    scalar("select public.set_grocery_basket($1,$2,$3)", [home, id, value]);
  try {
    await db.exec(
      "create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;",
    );
    const migrate = async (name: string) =>
      db.exec(
        await readFile(
          new URL(`../supabase/migrations/${name}`, import.meta.url),
          "utf8",
        ),
      );
    for (const name of [
      "202612010002_simple_household.sql",
      "202612010003_member_usernames.sql",
      "202612020001_shopping_item_notes.sql",
    ])
      await migrate(name);
    await db.query("insert into auth.users values($1),($2),($3)", [
      owner,
      member,
      outsider,
    ]);
    await db.query(
      "insert into public.households(id,name) values($1,'Home'),($2,'Other')",
      [home, other],
    );
    await db.query(
      "insert into public.household_members(household_id,user_id,role) values($1,$2,'owner'),($1,$3,'member'),($4,$5,'owner')",
      [home, owner, member, other, outsider],
    );
    await db.query(
      "insert into public.household_invitations(household_id) values($1)",
      [home],
    );
    await as(owner);
    const oldItem = String(
      await scalar(
        "select public.save_grocery_item($1,null,null,'Old',1,'kg','active',$2)",
        [home, crypto.randomUUID()],
      ),
    );
    const oldPurchase = await buy(oldItem, 500, "g");
    assert.equal((await item(oldItem)).status, "purchased"); // The original bug.
    await db.exec("reset role");
    await migrate("202612080001_basket_categories_members.sql");
    await as(owner);

    await t.test("existing mixed-unit purchases can be corrected", async () => {
      await buy(oldItem, 500, "g", { id: oldPurchase, version: 1 });
      assert.equal((await item(oldItem)).quantity, 0.5);
      assert.equal((await item(oldItem)).status, "active");
      await drop(oldPurchase, 2);
      assert.equal((await item(oldItem)).quantity, 1);
    });
    await t.test("database and browser unit rules agree", async () => {
      await db.exec("reset role");
      const units =
        "kg KG grams g litre L ml pcs piece packs pack bunch gas".split(" ");
      for (const from of units) {
        assert.equal(
          await scalar("select private.normal_unit($1)", [from]),
          normalUnit(from),
        );
        for (const to of units)
          for (const quantity of [0.5, 1.234, 750]) {
            const value = await scalar(
              "select private.convert_quantity($1,$2,$3)",
              [quantity, from, to],
            );
            assert.equal(
              value === null ? null : Number(value),
              convertQuantity(quantity, from, to),
              `${quantity} ${from} to ${to}`,
            );
          }
      }
      await as(owner);
    });
    await t.test(
      "compatible units are converted before subtracting",
      async () => {
        const rice = await add(1, "kg");
        const id = await buy(rice, 500, "g");
        assert.equal((await item(rice)).quantity, 0.5);
        assert.equal((await item(rice)).status, "active");
        await drop(id, 1);
        assert.equal((await item(rice)).quantity, 1);
        const milk = await add(1500, "ml");
        await buy(milk, 1, "litre");
        assert.equal((await item(milk)).quantity, 500);
      },
    );
    await t.test(
      "units that cannot be compared complete the item and restore exactly",
      async () => {
        const chicken = await add(1.5, "kg");
        const id = await buy(chicken, 1, "pack");
        assert.equal((await item(chicken)).status, "purchased");
        await drop(id, 1);
        assert.equal((await item(chicken)).quantity, 1.5);
        assert.equal((await item(chicken)).status, "active");
      },
    );
    await t.test(
      "changing the list unit later still restores the right amount",
      async () => {
        const flour = await add(3, "kg");
        const id = await buy(flour, 1, "kg");
        await scalar(
          "select public.save_grocery_item_with_category($1,$2,$3,'Flour',2000,'g','active',$4,'',null)",
          [home, flour, (await item(flour)).version, crypto.randomUUID()],
        );
        await drop(id, 1);
        assert.equal((await item(flour)).quantity, 3000);
      },
    );
    await t.test(
      "basket ticks are shared, conflict-free and cleared by buying",
      async () => {
        const eggs = await add(3, "pack");
        const { version } = await item(eggs);
        await as(member);
        await tick(eggs);
        await tick(eggs);
        await as(owner);
        assert.equal((await item(eggs)).in_basket, true);
        assert.equal((await item(eggs)).version, version);
        const id = await buy(eggs, 1, "pack");
        assert.equal((await item(eggs)).in_basket, false);
        await tick(eggs);
        await buy(eggs, 1, "pack", { id, version: 1 });
        assert.equal((await item(eggs)).in_basket, true);
        await buy(eggs, 2, "pack");
        await assert.rejects(tick(eggs), /no longer on the list/);
      },
    );
    await t.test(
      "undo restores purchases and items without double counting",
      async () => {
        const oil = await add(4, "bottle");
        const id = await buy(oil, 3, "bottle");
        await drop(id, 1);
        assert.equal((await item(oil)).quantity, 4);
        await undo(id);
        await undo(id);
        assert.equal((await item(oil)).quantity, 1);
        // Someone buys the rest between deletion and undo.
        await drop(id, 3);
        await buy(oil, 4, "bottle");
        await undo(id);
        assert.equal((await item(oil)).quantity, 0);
        await drop(id, 5);
        assert.equal((await item(oil)).quantity, 0);

        const salt = await add(2, "pack");
        const saltPurchase = await buy(salt, 1, "pack");
        await scalar("select public.delete_grocery_item($1,$2,$3)", [
          home,
          salt,
          (await item(salt)).version,
        ]);
        await drop(saltPurchase, 1);
        await scalar("select public.restore_grocery_item($1,$2)", [home, salt]);
        await scalar("select public.restore_grocery_item($1,$2)", [home, salt]);
        assert.equal((await item(salt)).deleted_at, null);
        assert.equal((await item(salt)).quantity, 2);
      },
    );
    await t.test(
      "categories are validated and kept by older clients",
      async () => {
        for (const id of categoryIds)
          assert.equal((await item(await add(1, "kg", id))).category, id);
        await assert.rejects(add(1, "kg", "cars"), { code: "23514" });
        const fish = await add(1, "kg", "meat");
        await scalar(
          "select public.save_grocery_item_with_note($1,$2,1,'Fish',2,'kg','active',$3,'')",
          [home, fish, crypto.randomUUID()],
        );
        assert.equal((await item(fish)).category, "meat");
      },
    );
    await t.test(
      "outsiders and anonymous users cannot use the new functions",
      async () => {
        const id = await add(1, "kg");
        await as(outsider);
        for (const sql of [
          "select public.set_grocery_basket($1,$2,true)",
          "select public.restore_grocery_item($1,$2)",
          "select public.restore_grocery_purchase($1,$2)",
          "select public.remove_grocery_member($1,$2)",
        ])
          await assert.rejects(scalar(sql, [home, id]), { code: "42501" });
        await assert.rejects(
          scalar("select public.leave_grocery_household($1)", [home]),
          { code: "42501" },
        );
        await assert.rejects(
          scalar("select public.set_grocery_basket($1,$2,true)", [other, id]),
          /no longer on the list/,
        );
        await db.exec("reset role;set role anon");
        await assert.rejects(tick(id), /permission denied/);
        await assert.rejects(
          scalar("select public.leave_grocery_household($1)", [home]),
          /permission denied/,
        );
      },
    );
    await t.test(
      "only owners remove members, and old invitations stop working",
      async () => {
        await as(member);
        await assert.rejects(
          scalar("select public.remove_grocery_member($1,$2)", [home, owner]),
          { code: "42501" },
        );
        await as(owner);
        const code = () =>
          scalar(
            "select code from public.household_invitations where household_id=$1",
            [home],
          );
        const oldCode = await code();
        await assert.rejects(
          scalar("select public.remove_grocery_member($1,$2)", [home, owner]),
          /no longer in your household/,
        );
        await assert.rejects(
          scalar("select public.leave_grocery_household($1)", [home]),
          /owner cannot leave/,
        );
        await scalar("select public.remove_grocery_member($1,$2)", [
          home,
          member,
        ]);
        const newCode = await code();
        await as(member);
        assert.equal(
          Number(
            await scalar("select count(*) from public.grocery_list_items"),
          ),
          0,
        );
        await assert.rejects(
          scalar("select public.join_grocery_household($1)", [oldCode]),
          /invalid or expired/,
        );
        await scalar("select public.join_grocery_household($1)", [newCode]);
        await scalar("select public.leave_grocery_household($1)", [home]);
        assert.equal(
          Number(await scalar("select count(*) from public.household_members")),
          0,
        );
      },
    );
  } finally {
    await db.close();
  }
});
