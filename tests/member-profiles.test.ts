import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  contributorName,
  usernameSchema,
  groceryItemSchema,
} from "../src/lib/grocery";

test("username validation and truthful contributor labels", () => {
  assert.equal(usernameSchema.parse("  Wan_Afiq  "), "wan_afiq");
  for (const name of ["ab", "name with spaces", "<script>", "a".repeat(25)])
    assert.equal(usernameSchema.safeParse(name).success, false);
  const members = [
    { user_id: "u1", username: "afiq", role: "owner" },
    { user_id: "u2", username: null, role: "member" },
  ];
  assert.equal(contributorName("u1", members), "@afiq");
  assert.equal(contributorName("u2", members), "Household member");
  assert.equal(contributorName(null, members), "Not recorded");
  assert.equal(contributorName("former", members), "Former member");
  const parsed = groceryItemSchema.parse({
    name: "Rice",
    quantity: 2,
    unit: "kg",
    request_id: crypto.randomUUID(),
    created_by: "spoofed",
  });
  assert.equal("created_by" in parsed, false);
});
test("profile RLS and trusted automatic record attribution", async (t) => {
  const db = new PGlite();
  const owner = crypto.randomUUID(),
    member = crypto.randomUUID(),
    outsider = crypto.randomUUID(),
    home = crypto.randomUUID(),
    other = crypto.randomUUID();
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
          "../supabase/migrations/202612010002_simple_household.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    for (const id of [owner, member, outsider])
      await db.query("insert into auth.users values($1)", [id]);
    await db.query(
      "insert into public.households(id,name) values($1,'Home'),($2,'Other')",
      [home, other],
    );
    await db.query(
      "insert into public.household_members(household_id,user_id,role) values($1,$2,'owner'),($1,$3,'member'),($4,$5,'owner')",
      [home, owner, member, other, outsider],
    );
    await as(owner);
    const legacy = String(
      await scalar(
        "select public.save_grocery_item($1,null,null,'Old item',2,'kg','active',$2)",
        [home, crypto.randomUUID()],
      ),
    );
    await db.exec("reset role");
    await db.exec(
      await readFile(
        new URL(
          "../supabase/migrations/202612010003_member_usernames.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await t.test(
      "migration leaves untracked historical authors unknown",
      async () => {
        assert.equal(
          await scalar(
            "select created_by from public.grocery_list_items where id=$1",
            [legacy],
          ),
          null,
        );
      },
    );
    await as(owner);
    await db.query(
      "insert into public.member_profiles(user_id,username) values($1,'afiq')",
      [owner],
    );
    await as(member);
    await db.query(
      "insert into public.member_profiles(user_id,username) values($1,'family_member')",
      [member],
    );
    await as(outsider);
    await db.query(
      "insert into public.member_profiles(user_id,username) values($1,'outsider')",
      [outsider],
    );
    await t.test(
      "members see only their own household's usernames",
      async () => {
        await as(owner);
        assert.deepEqual(
          (
            await rows(
              "select username from public.member_profiles order by username",
            )
          ).map((r) => r.username),
          ["afiq", "family_member"],
        );
        await as(outsider);
        assert.deepEqual(
          (await rows("select username from public.member_profiles")).map(
            (r) => r.username,
          ),
          ["outsider"],
        );
      },
    );
    await t.test(
      "users cannot rename or impersonate another member",
      async () => {
        await as(member);
        await db.query(
          "update public.member_profiles set username='spoofed' where user_id=$1",
          [owner],
        );
        assert.equal(
          await scalar(
            "select username from public.member_profiles where user_id=$1",
            [owner],
          ),
          "afiq",
        );
        await assert.rejects(
          db.query(
            "update public.member_profiles set user_id=$1 where user_id=$2",
            [outsider, member],
          ),
          { code: "42501" },
        );
        await assert.rejects(
          db.query(
            "insert into public.member_profiles(user_id,username) values($1,'spoofed') on conflict(user_id) do update set username=excluded.username",
            [owner],
          ),
          { code: "42501" },
        );
        await assert.rejects(
          db.query(
            "update public.member_profiles set username='afiq' where user_id=$1",
            [member],
          ),
          { code: "23505" },
        );
      },
    );
    let item: string, purchase: string;
    await t.test(
      "new items use the signed-in author and edits preserve that author",
      async () => {
        await as(owner);
        item = String(
          await scalar(
            "select public.save_grocery_item($1,null,null,'Milk',2,'bottle','active',$2)",
            [home, crypto.randomUUID()],
          ),
        );
        assert.equal(
          await scalar(
            "select created_by from public.grocery_list_items where id=$1",
            [item],
          ),
          owner,
        );
        await as(member);
        await scalar(
          "select public.save_grocery_item($1,$2,1,'Fresh milk',2,'bottle','active',$3)",
          [home, item, crypto.randomUUID()],
        );
        assert.equal(
          await scalar(
            "select created_by from public.grocery_list_items where id=$1",
            [item],
          ),
          owner,
        );
        await assert.rejects(
          db.query(
            "update public.grocery_list_items set created_by=$1 where id=$2",
            [member, item],
          ),
          { code: "42501" },
        );
      },
    );
    await t.test(
      "purchase recording attributes the recorder separately from the list author",
      async () => {
        await as(member);
        purchase = String(
          await scalar(
            "select public.save_grocery_purchase($1,null,null,'Fresh milk',1,'bottle',500,(now() at time zone 'Asia/Kuala_Lumpur')::date,$2,$3)",
            [home, item, crypto.randomUUID()],
          ),
        );
        assert.equal(
          await scalar(
            "select created_by from public.grocery_purchases where id=$1",
            [purchase],
          ),
          member,
        );
        assert.equal(
          await scalar(
            "select created_by from public.grocery_list_items where id=$1",
            [item],
          ),
          owner,
        );
        await as(owner);
        await scalar(
          "select public.save_grocery_purchase($1,$2,1,'Fresh milk',1,'bottle',600,(now() at time zone 'Asia/Kuala_Lumpur')::date,null,$3)",
          [home, purchase, crypto.randomUUID()],
        );
        assert.equal(
          await scalar(
            "select created_by from public.grocery_purchases where id=$1",
            [purchase],
          ),
          member,
        );
      },
    );
    await t.test(
      "username updates resolve for previous contributions without changing authors",
      async () => {
        await as(member);
        await db.query(
          "update public.member_profiles set username='new_name' where user_id=$1",
          [member],
        );
        await as(owner);
        assert.equal(
          await scalar(
            "select p.username from public.grocery_purchases r join public.member_profiles p on p.user_id=r.created_by where r.id=$1",
            [purchase],
          ),
          "new_name",
        );
      },
    );
    await t.test("anonymous clients cannot read profiles", async () => {
      await db.exec("reset role;set role anon");
      await assert.rejects(rows("select * from public.member_profiles"), {
        code: "42501",
      });
    });
  } finally {
    await db.close();
  }
});
