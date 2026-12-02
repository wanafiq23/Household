import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Runs the real migration and PL/pgSQL in embedded PostgreSQL. Supabase's
// auth.uid() and role names are stubbed; hosted Auth is tested separately.
test("database transactions and household isolation", async (t) => {
  const db = new PGlite();
  const ids = Array.from(
    { length: 12 },
    (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
  );
  const [
    user,
    outsider,
    home,
    otherHome,
    cat,
    otherCat,
    store,
    otherStore,
    prod,
    otherProd,
  ] = ids;
  const query = async <T extends Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => (await db.query<T>(sql, params)).rows;
  const scalar = async (sql: string, params: unknown[] = []) =>
    Object.values((await query(sql, params))[0])[0];
  const rejected = (sql: string, params: unknown[], code: string) =>
    assert.rejects(
      db.query(sql, params),
      (e: unknown) => (e as { code: string }).code === code,
    );
  const balance = () =>
    scalar("select quantity from public.inventory where product_id=$1", [prod]);
  try {
    await db.exec(
      "create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;",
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
    await db.query("insert into auth.users values ($1),($2)", [user, outsider]);
    await db.query(
      "insert into public.households(id,name) values($1,'Family'),($2,'Other')",
      [home, otherHome],
    );
    await db.query(
      "insert into public.household_members(household_id,user_id,role) values($1,$2,'owner'),($3,$4,'owner')",
      [home, user, otherHome, outsider],
    );
    await db.query(
      "insert into public.categories(id,household_id,name) values($1,$2,'Pantry'),($3,$4,'Other pantry')",
      [cat, home, otherCat, otherHome],
    );
    await db.query(
      "insert into public.supermarkets(id,household_id,name) values($1,$2,'Store'),($3,$4,'Other store')",
      [store, home, otherStore, otherHome],
    );
    await db.query(
      "insert into public.products(id,household_id,category_id,name,unit) values($1,$2,$3,'Rice','kg'),($4,$5,$6,'Other rice','kg')",
      [prod, home, cat, otherProd, otherHome, otherCat],
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      user,
    ]);
    await db.exec("set role authenticated");

    await t.test(
      "RLS hides other households and blocks membership changes",
      async () => {
        assert.equal((await query("select * from public.products")).length, 1);
        assert.equal(
          (await query("select * from public.household_members")).length,
          1,
        );
        await rejected(
          "insert into public.household_members(household_id,user_id) values($1,$2)",
          [otherHome, user],
          "42501",
        );
        await rejected(
          "insert into public.categories(household_id,name) values($1,'Intruder')",
          [otherHome],
          "42501",
        );
        await rejected(
          "select public.change_stock($1,$2,1,'adjustment','Opening stock',$3)",
          [otherHome, otherProd, crypto.randomUUID()],
          "42501",
        );
      },
    );
    await t.test("direct stock and purchase writes are denied", async () => {
      await rejected(
        "insert into public.inventory_movements(household_id,product_id,quantity_delta,type) values($1,$2,9,'purchase')",
        [home, prod],
        "42501",
      );
      await rejected(
        "insert into public.purchases(household_id,supermarket_id,purchase_date,request_id) values($1,$2,current_date,$3)",
        [home, store, crypto.randomUUID()],
        "42501",
      );
    });
    await t.test("opening stock is a ledger movement", async () => {
      await scalar(
        "select public.change_stock($1,$2,2,'adjustment','Opening stock',$3)",
        [home, prod, crypto.randomUUID()],
      );
      assert.equal(Number(await balance()), 2);
    });
    let shopping: unknown;
    await t.test(
      "shopping entries merge for the same active product",
      async () => {
        shopping = await scalar("select public.add_shopping($1,$2,2,'')", [
          home,
          prod,
        ]);
        assert.equal(
          await scalar("select public.add_shopping($1,$2,2,'')", [home, prod]),
          shopping,
        );
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.shopping_items where id=$1",
              [shopping],
            ),
          ),
          4,
        );
      },
    );
    let receipt: unknown;
    await t.test("draft purchases do not affect inventory", async () => {
      receipt = await scalar(
        "select public.save_purchase($1,null,$2,null,$3,current_date,'',$4::jsonb)",
        [
          home,
          crypto.randomUUID(),
          store,
          JSON.stringify([
            {
              product_id: prod,
              quantity: 3,
              line_total_sen: 1800,
              shopping_item_id: shopping,
            },
          ]),
        ],
      );
      assert.equal(Number(await balance()), 2);
    });
    await t.test(
      "confirmation atomically adds stock and partially fulfils shopping",
      async () => {
        await scalar("select public.confirm_purchase($1,$2,1)", [
          home,
          receipt,
        ]);
        assert.equal(Number(await balance()), 5);
        assert.equal(
          Number(
            await scalar(
              "select quantity from public.shopping_items where id=$1",
              [shopping],
            ),
          ),
          1,
        );
        assert.equal(
          await scalar("select status from public.purchases where id=$1", [
            receipt,
          ]),
          "confirmed",
        );
      },
    );
    await t.test("confirmation retries do not duplicate stock", async () => {
      await scalar("select public.confirm_purchase($1,$2,1)", [home, receipt]);
      assert.equal(Number(await balance()), 5);
      assert.equal(
        Number(
          await scalar(
            "select count(*) from public.inventory_movements where type='purchase'",
          ),
        ),
        1,
      );
    });
    const consumeRequest = crypto.randomUUID();
    await t.test(
      "consumption is retry-safe and does not alter expenses",
      async () => {
        await scalar(
          "select public.change_stock($1,$2,-1,'consumption','Dinner',$3)",
          [home, prod, consumeRequest],
        );
        await scalar(
          "select public.change_stock($1,$2,-1,'consumption','Dinner',$3)",
          [home, prod, consumeRequest],
        );
        assert.equal(Number(await balance()), 4);
        assert.equal(
          Number(
            await scalar(
              "select sum(i.line_total_sen) from public.purchase_items i join public.purchases p on p.id=i.purchase_id where p.status='confirmed'",
            ),
          ),
          1800,
        );
        await rejected(
          "select public.change_stock($1,$2,-2,'consumption','Dinner',$3)",
          [home, prod, consumeRequest],
          "P0001",
        );
      },
    );
    await t.test(
      "negative stock is rejected and changes roll back",
      async () => {
        await rejected(
          "select public.change_stock($1,$2,-10,'consumption','Dinner',$3)",
          [home, prod, crypto.randomUUID()],
          "23514",
        );
        assert.equal(Number(await balance()), 4);
      },
    );
    await t.test(
      "used units and confirmed purchases cannot be edited",
      async () => {
        await rejected(
          "update public.products set unit='pack' where id=$1",
          [prod],
          "P0001",
        );
        await rejected(
          "select public.save_purchase($1,$2,$3,2,$4,current_date,'',$5::jsonb)",
          [
            home,
            receipt,
            crypto.randomUUID(),
            store,
            JSON.stringify([
              { product_id: prod, quantity: 1, line_total_sen: 100 },
            ]),
          ],
          "40001",
        );
      },
    );
    await t.test(
      "invalid purchase lines roll back the entire draft",
      async () => {
        const before = await scalar("select count(*) from public.purchases");
        await rejected(
          "select public.save_purchase($1,null,$2,null,$3,current_date,'',$4::jsonb)",
          [
            home,
            crypto.randomUUID(),
            store,
            JSON.stringify([
              { product_id: prod, quantity: 1, line_total_sen: 100 },
              { product_id: otherProd, quantity: 1, line_total_sen: 100 },
            ]),
          ],
          "P0001",
        );
        assert.equal(
          await scalar("select count(*) from public.purchases"),
          before,
        );
      },
    );
    await t.test(
      "voiding fails when reversal would leave negative stock",
      async () => {
        await scalar(
          "select public.change_stock($1,$2,-3,'consumption','Dinner',$3)",
          [home, prod, crypto.randomUUID()],
        );
        await rejected(
          "select public.void_purchase($1,$2,2)",
          [home, receipt],
          "23514",
        );
        assert.equal(
          await scalar("select status from public.purchases where id=$1", [
            receipt,
          ]),
          "confirmed",
        );
      },
    );
    await t.test(
      "valid voids reverse stock exactly once and exclude spending",
      async () => {
        await scalar(
          "select public.change_stock($1,$2,2,'adjustment','Corrected count',$3)",
          [home, prod, crypto.randomUUID()],
        );
        await scalar("select public.void_purchase($1,$2,2)", [home, receipt]);
        await scalar("select public.void_purchase($1,$2,2)", [home, receipt]);
        assert.equal(Number(await balance()), 0);
        assert.equal(
          Number(
            await scalar(
              "select count(*) from public.purchases where status='confirmed'",
            ),
          ),
          0,
        );
      },
    );
    await t.test(
      "cross-household references are rejected by foreign keys",
      async () => {
        await rejected(
          "insert into public.products(household_id,category_id,name,unit) values($1,$2,'Bad','kg')",
          [home, otherCat],
          "23503",
        );
      },
    );
    await t.test(
      "anonymous users cannot read records or execute stock functions",
      async () => {
        await db.exec("reset role; set role anon");
        await rejected("select * from public.products", [], "42501");
        await rejected(
          "select public.change_stock($1,$2,1,'adjustment','Opening stock',$3)",
          [home, prod, crypto.randomUUID()],
          "42501",
        );
      },
    );
  } finally {
    await db.close();
  }
});
