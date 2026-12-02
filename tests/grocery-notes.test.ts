import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { groceryItemSchema } from "../src/lib/grocery";

test("optional shopping notes validate and normalize", () => {
  const item = {
    name: "Milk",
    quantity: 1,
    unit: "bottle",
    request_id: crypto.randomUUID(),
  };
  assert.equal(groceryItemSchema.parse(item).note, "");
  assert.equal(
    groceryItemSchema.parse({ ...item, note: "  No sugar\nBrand A  " }).note,
    "No sugar\nBrand A",
  );
  assert.equal(
    groceryItemSchema.safeParse({ ...item, note: "x".repeat(501) }).success,
    false,
  );
});

test("notes preserve retries, authors, versions and household isolation", async () => {
  const db = new PGlite();
  const owner = crypto.randomUUID(),
    outsider = crypto.randomUUID();
  const home = crypto.randomUUID(),
    other = crypto.randomUUID();
  const request = crypto.randomUUID();
  try {
    await db.exec(
      "create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;",
    );
    for (const migration of [
      "202612010002_simple_household.sql",
      "202612010003_member_usernames.sql",
      "202612020001_shopping_item_notes.sql",
    ])
      await db.exec(
        await readFile(
          new URL(`../supabase/migrations/${migration}`, import.meta.url),
          "utf8",
        ),
      );
    await db.query("insert into auth.users values($1),($2)", [owner, outsider]);
    await db.query(
      "insert into public.households(id,name) values($1,'Family'),($2,'Other')",
      [home, other],
    );
    await db.query(
      "insert into public.household_members(household_id,user_id,role) values($1,$2,'owner'),($3,$4,'owner')",
      [home, owner, other, outsider],
    );
    const as = async (user: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        user,
      ]);
      await db.exec("set role authenticated");
    };
    const save = async (
      id: string | null,
      version: number | null,
      note: string,
    ) =>
      (
        await db.query<{ id: string }>(
          "select public.save_grocery_item_with_note($1,$2,$3,'Milk',2,'bottle','active',$4,$5) as id",
          [home, id, version, request, note],
        )
      ).rows[0].id;
    await as(owner);
    const id = await save(null, null, "  Unsweetened\nBrand A  ");
    assert.equal(await save(null, null, "Retry must not overwrite"), id);
    const read = async () =>
      (
        await db.query<{ note: string; version: number; created_by: string }>(
          "select note,version,created_by from public.grocery_list_items where id=$1",
          [id],
        )
      ).rows[0];
    assert.equal((await read()).note, "Unsweetened\nBrand A");
    assert.equal((await read()).created_by, owner);
    await save(id, 1, "Brand B");
    await assert.rejects(save(id, 1, "Stale overwrite"), /changed/);
    await assert.rejects(save(id, 2, "x".repeat(501)), /check constraint/);
    assert.equal((await read()).note, "Brand B");
    assert.equal((await read()).version, 2);
    assert.equal((await read()).created_by, owner);
    await save(id, 2, "");
    assert.equal((await read()).note, "");
    await db.query(
      "select public.save_grocery_item($1,null,null,'Rice',1,'kg','active',$2)",
      [home, crypto.randomUUID()],
    );
    await as(outsider);
    assert.equal(
      (
        await db.query("select * from public.grocery_list_items where id=$1", [
          id,
        ])
      ).rows.length,
      0,
    );
    await assert.rejects(save(id, 3, "Cross household"), /Access denied/);
    await db.exec("reset role; set role anon");
    await assert.rejects(save(null, null, "Anonymous"), /permission denied/);
  } finally {
    await db.close();
  }
});
