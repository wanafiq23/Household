import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("minimal grocery workflows, invitations and household isolation", async (t) => {
  const db = new PGlite();
  const uuid = () => crypto.randomUUID();
  const owner = uuid(),
    outsider = uuid(),
    newcomer = uuid(),
    joiner = uuid();
  const home = uuid(),
    other = uuid();
  const rows = async (sql: string, args: unknown[] = []) =>
    (await db.query<Record<string, unknown>>(sql, args)).rows;
  const scalar = async (sql: string, args: unknown[] = []) =>
    Object.values((await rows(sql, args))[0])[0];
  const as = async (user: string) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      user,
    ]);
    await db.exec("set role authenticated");
  };
  try {
    await db.exec(
      "create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;",
    );
    await db.exec(
      await readFile(
        new URL(
          "../supabase/migrations/202612010001_initial.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    for (const id of [owner, outsider, newcomer, joiner])
      await db.query("insert into auth.users values($1)", [id]);
    await db.query(
      "insert into public.households(id,name) values($1,'Family'),($2,'Other')",
      [home, other],
    );
    await db.query(
      "insert into public.household_members(household_id,user_id,role) values($1,$2,'owner'),($3,$4,'owner')",
      [home, owner, other, outsider],
    );
    // Seed a historical receipt with a recurring implied unit price.
    const category = uuid(),
      store = uuid(),
      product = uuid(),
      receipt = uuid(),
      line = uuid();
    await db.query(
      "insert into public.categories(id,household_id,name) values($1,$2,'Pantry')",
      [category, home],
    );
    await db.query(
      "insert into public.supermarkets(id,household_id,name) values($1,$2,'Store')",
      [store, home],
    );
    await db.query(
      "insert into public.products(id,household_id,category_id,name,unit) values($1,$2,$3,'Rice','kg')",
      [product, home, category],
    );
    await db.query(
      "insert into public.purchases(id,household_id,supermarket_id,purchase_date,status,request_id,created_by) values($1,$2,$3,current_date,'confirmed',$4,$5)",
      [receipt, home, store, uuid(), owner],
    );
    await db.query(
      "insert into public.purchase_items(id,household_id,purchase_id,product_id,quantity,line_total_sen,category_id_snapshot) values($1,$2,$3,$4,3,10,$5)",
      [line, home, receipt, product, category],
    );
    await db.exec(
      await readFile(
        new URL(
          "../supabase/migrations/202612010002_simple_household.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await as(owner);
    const date = String(
      await scalar(
        "select (now() at time zone 'Asia/Kuala_Lumpur')::date::text",
      ),
    );
    await t.test("migration preserves confirmed history exactly", async () => {
      assert.equal(
        Number(
          await scalar(
            "select total_sen from public.grocery_purchases where id=$1",
            [line],
          ),
        ),
        10,
      );
    });
    let item: string;
    let purchase: string;
    await t.test(
      "direct item creation needs only name, quantity and unit",
      async () => {
        item = String(
          await scalar(
            "select public.save_grocery_item($1,null,null,'Milk',4,'bottle','active',$2)",
            [home, uuid()],
          ),
        );
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.grocery_list_items where id=$1",
              [item],
            ),
          ),
          4,
        );
      },
    );
    await t.test(
      "purchase conversion atomically updates list and spending",
      async () => {
        const req = uuid();
        purchase = String(
          await scalar(
            "select public.save_grocery_purchase($1,null,null,'Milk',2,'bottle',500,$2,$3,$4)",
            [home, date, item, req],
          ),
        );
        assert.equal(
          Number(
            await scalar(
              "select total_sen from public.grocery_purchases where id=$1",
              [purchase],
            ),
          ),
          1000,
        );
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.grocery_list_items where id=$1",
              [item],
            ),
          ),
          2,
        );
        assert.equal(
          String(
            await scalar(
              "select public.save_grocery_purchase($1,null,null,'Milk',2,'bottle',500,$2,$3,$4)",
              [home, date, item, req],
            ),
          ),
          purchase,
        );
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.grocery_list_items where id=$1",
              [item],
            ),
          ),
          2,
        );
      },
    );
    await t.test(
      "editing a purchase adjusts the linked quantity and recorded total",
      async () => {
        await scalar(
          "select public.save_grocery_purchase($1,$2,1,'Milk',1,'bottle',700,$3,null,$4)",
          [home, purchase, date, uuid()],
        );
        assert.equal(
          Number(
            await scalar(
              "select total_sen from public.grocery_purchases where id=$1",
              [purchase],
            ),
          ),
          700,
        );
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.grocery_list_items where id=$1",
              [item],
            ),
          ),
          3,
        );
        await assert.rejects(
          scalar(
            "select public.save_grocery_purchase($1,$2,1,'Milk',1,'bottle',800,$3,null,$4)",
            [home, purchase, date, uuid()],
          ),
          { code: "40001" },
        );
      },
    );
    await t.test(
      "deleting purchases restores only the quantity actually consumed",
      async () => {
        await scalar("select public.delete_grocery_purchase($1,$2,2)", [
          home,
          purchase,
        ]);
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.grocery_list_items where id=$1",
              [item],
            ),
          ),
          4,
        );
        assert.equal(
          Number(
            await scalar(
              "select count(*) from public.grocery_purchases where id=$1 and deleted_at is null",
              [purchase],
            ),
          ),
          0,
        );
        const id = String(
          await scalar(
            "select public.save_grocery_purchase($1,null,null,'Milk',6,'bottle',100,$2,$3,$4)",
            [home, date, item, uuid()],
          ),
        );
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.grocery_list_items where id=$1",
              [item],
            ),
          ),
          0,
        );
        await scalar("select public.delete_grocery_purchase($1,$2,1)", [
          home,
          id,
        ]);
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.grocery_list_items where id=$1",
              [item],
            ),
          ),
          4,
        );
      },
    );
    await t.test("bad purchases roll back shopping changes", async () => {
      await assert.rejects(
        scalar(
          "select public.save_grocery_purchase($1,null,null,'',1,'bottle',500,$2,$3,$4)",
          [home, date, item, uuid()],
        ),
      );
      assert.equal(
        Number(
          await scalar(
            "select quantity from public.grocery_list_items where id=$1",
            [item],
          ),
        ),
        4,
      );
    });
    await t.test(
      "monthly budgets are shared and marking purchased does not invent spending",
      async () => {
        await db.query(
          "insert into public.monthly_budgets(household_id,month_start,amount_sen) values($1,date_trunc('month',now())::date,10000)",
          [home],
        );
        assert.equal(
          Number(
            await scalar(
              "select amount_sen from public.monthly_budgets where household_id=$1",
              [home],
            ),
          ),
          10000,
        );
        const before = await scalar(
          "select sum(total_sen) from public.grocery_purchases where deleted_at is null",
        );
        const version = await scalar(
          "select version from public.grocery_list_items where id=$1",
          [item],
        );
        await scalar(
          "select public.save_grocery_item($1,$2,$3,'Milk',4,'bottle','purchased',$4)",
          [home, item, version, uuid()],
        );
        assert.equal(
          await scalar(
            "select sum(total_sen) from public.grocery_purchases where deleted_at is null",
          ),
          before,
        );
        assert.equal(
          await scalar(
            "select status from public.grocery_list_items where id=$1",
            [item],
          ),
          "purchased",
        );
        await assert.rejects(
          scalar(
            "select public.save_grocery_purchase($1,null,null,'Too expensive',999999,'kg',100000000,$2,null,$3)",
            [home, date, uuid()],
          ),
          { code: "23514" },
        );
      },
    );
    await t.test(
      "cross-household access and direct writes are blocked",
      async () => {
        await as(outsider);
        assert.equal(
          (await rows("select * from public.grocery_list_items")).length,
          0,
        );
        await assert.rejects(
          scalar("select public.delete_grocery_item($1,$2,1)", [home, item]),
          { code: "42501" },
        );
        await assert.rejects(
          scalar(
            "select public.save_grocery_purchase($1,null,null,'Milk',1,'bottle',100,$2,$3,$4)",
            [other, date, item, uuid()],
          ),
          { code: "23503" },
        );
        await assert.rejects(
          db.query("update public.grocery_purchases set unit_price_sen=0"),
          { code: "42501" },
        );
      },
    );
    let newHome: string, code: string;
    await t.test(
      "new users can create a household once and generate invitations",
      async () => {
        await as(newcomer);
        newHome = String(
          await scalar("select public.create_grocery_household('New family')"),
        );
        code = String(
          await scalar(
            "select code from public.household_invitations where household_id=$1",
            [newHome],
          ),
        );
        assert.match(code, /^[a-f0-9]{32}$/);
        await assert.rejects(
          scalar("select public.create_grocery_household('Duplicate')"),
        );
      },
    );
    await t.test(
      "invitation join grants only the intended household",
      async () => {
        await as(joiner);
        assert.equal(
          (await rows("select * from public.household_invitations")).length,
          0,
        );
        await assert.rejects(
          scalar("select public.join_grocery_household('invalid')"),
        );
        assert.equal(
          String(
            await scalar("select public.join_grocery_household($1)", [code]),
          ),
          newHome,
        );
        assert.equal(
          String(
            await scalar(
              "select role from public.household_members where user_id=$1",
              [joiner],
            ),
          ),
          "member",
        );
        await assert.rejects(
          scalar("select public.update_grocery_household($1,'Takeover',true)", [
            newHome,
          ]),
          { code: "42501" },
        );
      },
    );
    await t.test(
      "owners can rotate invitations and expired codes cannot be used",
      async () => {
        await as(newcomer);
        await scalar("select public.update_grocery_household($1,null,true)", [
          newHome,
        ]);
        assert.notEqual(
          String(
            await scalar(
              "select code from public.household_invitations where household_id=$1",
              [newHome],
            ),
          ),
          code,
        );
        await db.exec("reset role");
        await db.query(
          "update public.household_invitations set expires_at=now()-interval '1 minute' where household_id=$1",
          [newHome],
        );
        const fresh = uuid();
        await db.query("insert into auth.users values($1)", [fresh]);
        const expired = String(
          await scalar(
            "select code from public.household_invitations where household_id=$1",
            [newHome],
          ),
        );
        await as(fresh);
        await assert.rejects(
          scalar("select public.join_grocery_household($1)", [expired]),
        );
      },
    );
    await t.test(
      "anonymous users cannot use household or purchase RPCs",
      async () => {
        await db.exec("reset role;set role anon");
        await assert.rejects(
          scalar("select public.create_grocery_household('Anonymous')"),
          { code: "42501" },
        );
        await assert.rejects(rows("select * from public.grocery_purchases"), {
          code: "42501",
        });
      },
    );
  } finally {
    await db.close();
  }
});

test("a fresh project needs only the minimal grocery migration", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;",
    );
    await db.exec(
      await readFile(
        new URL(
          "../supabase/migrations/202612010002_simple_household.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const uid = crypto.randomUUID();
    await db.query("insert into auth.users values($1)", [uid]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      uid,
    ]);
    await db.exec("set role authenticated");
    const home = (
      await db.query<{ id: string }>(
        "select public.create_grocery_household('Fresh family') id",
      )
    ).rows[0].id;
    await db.query(
      "insert into public.monthly_budgets(household_id,month_start,amount_sen) values($1,date_trunc('month',now())::date,10000)",
      [home],
    );
    const result = (
      await db.query<{ id: string }>(
        "select public.save_grocery_purchase($1,null,null,'Apples',2,'piece',250,(now() at time zone 'Asia/Kuala_Lumpur')::date,null,$2) id",
        [home, crypto.randomUUID()],
      )
    ).rows[0].id;
    assert.equal(
      Number(
        (
          await db.query<{ total_sen: number }>(
            "select total_sen from public.grocery_purchases where id=$1",
            [result],
          )
        ).rows[0].total_sen,
      ),
      500,
    );
    await db.exec("reset role");
    assert.equal(
      (
        await db.query<{ legacy: string | null }>(
          "select to_regclass('public.inventory_movements')::text legacy",
        )
      ).rows[0].legacy,
      null,
    );
  } finally {
    await db.close();
  }
});
