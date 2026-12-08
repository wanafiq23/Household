import { NextRequest, NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { ApiError, context } from "@/lib/server";
import { grocerySnapshot } from "@/lib/grocery-server";
import {
  groceryItemSchema,
  groceryPurchaseSchema,
  usernameSchema,
} from "@/lib/grocery";
import { householdMembers, missingProfiles } from "@/lib/member-server";
import { configured, supabaseServer } from "@/lib/supabase/server";
import { sameOrigin } from "@/lib/request-origin";
import { today } from "@/lib/dates";
export const dynamic = "force-dynamic";
const missingFunction = (error: { code?: string } | null) =>
  ["PGRST202", "42883"].includes(error?.code ?? "");
const updateNeeded = () =>
  new ApiError(
    503,
    "This needs a database update. Ask the website owner to apply the latest migration.",
    "DATABASE_UPDATE_NEEDED",
  );
type Params = { params: Promise<{ path: string[] }> };
const reply = (data: unknown, status = 200) =>
  NextResponse.json(
    { data },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
async function handle(req: NextRequest, route: Params) {
  try {
    if (!configured())
      throw new ApiError(503, "Supabase is not configured.", "NOT_CONFIGURED");
    const path = (await route.params).path;
    if (path.length > 2) throw new ApiError(404, "Endpoint not found.");
    const [resource, id] = path;
    if (req.method !== "GET" && !sameOrigin(req))
      throw new ApiError(403, "Invalid request origin.");
    if (Number(req.headers.get("content-length") ?? 0) > 20000)
      throw new ApiError(413, "Request is too large.");
    const body =
      req.method === "GET"
        ? {}
        : await req.json().catch(() => {
            throw new ApiError(400, "Send valid JSON.");
          });
    if (resource === "household" && !id && req.method === "POST") {
      const db = await supabaseServer();
      const {
        data: { user },
      } = await db.auth.getUser();
      if (!user) throw new ApiError(401, "Please sign in.");
      const p = z
        .discriminatedUnion("action", [
          z.object({
            action: z.literal("create"),
            name: z.string().trim().min(1).max(120),
          }),
          z.object({
            action: z.literal("join"),
            code: z
              .string()
              .trim()
              .regex(/^[a-fA-F0-9]{32}$/, "Enter the full invitation code."),
          }),
        ])
        .parse(body);
      const { data, error } =
        p.action === "create"
          ? await db.rpc("create_grocery_household", { p_name: p.name })
          : await db.rpc("join_grocery_household", { p_code: p.code });
      if (error) throw error;
      return reply(data, 201);
    }
    const ctx = await context();
    const { db, household } = ctx;
    if (resource === "profile" && !id && req.method === "PATCH") {
      const p = z.object({ username: usernameSchema }).parse(body);
      const { data, error } = await db
        .from("member_profiles")
        .upsert(
          {
            user_id: ctx.user.id,
            username: p.username,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        )
        .select("username")
        .single();
      if (error?.code === "23505")
        throw new ApiError(
          409,
          "That username is already in use. Choose another.",
        );
      if (missingProfiles(error))
        throw new ApiError(
          503,
          "Usernames need a database update. Ask the website owner to finish setup.",
        );
      if (error) throw error;
      return reply(data);
    }
    if (resource === "snapshot" && !id && req.method === "GET")
      return reply(await grocerySnapshot(ctx));
    if (resource === "household" && !id) {
      if (req.method === "GET") {
        const [home, invite, people] = await Promise.all([
          db.from("households").select("id,name").eq("id", household).single(),
          db
            .from("household_invitations")
            .select("code,expires_at")
            .eq("household_id", household)
            .maybeSingle(),
          householdMembers(ctx),
        ]);
        if (home.error) throw home.error;
        if (invite.error) throw invite.error;
        return reply({
          household: home.data,
          role: ctx.role,
          invite: invite.data,
          members: people.members.length,
          member_names: people.members,
          profiles_ready: people.ready,
        });
      }
      if (req.method === "PATCH") {
        const p = z
          .object({
            name: z.string().trim().min(1).max(120).optional(),
            rotate_invite: z.boolean().default(false),
          })
          .parse(body);
        const { error } = await db.rpc("update_grocery_household", {
          p_household: household,
          p_name: p.name ?? null,
          p_rotate: p.rotate_invite,
        });
        if (error) throw error;
        return reply(true);
      }
    }
    if (resource === "budget" && id && req.method === "PUT") {
      z.string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .parse(id);
      const p = z
        .object({ amount_sen: z.number().int().min(0).max(100000000) })
        .parse(body);
      const { data, error } = await db
        .from("monthly_budgets")
        .upsert(
          {
            household_id: household,
            month_start: id + "-01",
            amount_sen: p.amount_sen,
            updated_by: ctx.user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "household_id,month_start" },
        )
        .select()
        .single();
      if (error) throw error;
      return reply(data);
    }
    if (resource === "members" && id && req.method === "DELETE") {
      const { error } =
        id === "me"
          ? await db.rpc("leave_grocery_household", { p_household: household })
          : await db.rpc("remove_grocery_member", {
              p_household: household,
              p_user: z.uuid().parse(id),
            });
      if (missingFunction(error)) throw updateNeeded();
      if (error) throw error;
      return reply(true);
    }
    if (!["items", "purchases"].includes(resource))
      throw new ApiError(404, "Endpoint not found.");
    if (id) z.uuid().parse(id);
    if (req.method === "PUT" && id) {
      const restore = z.object({ restore: z.literal(true) }).safeParse(body);
      let result;
      if (restore.success)
        result = await db.rpc(
          resource === "items"
            ? "restore_grocery_item"
            : "restore_grocery_purchase",
          { p_household: household, p_id: id },
        );
      else if (resource === "items") {
        const p = z.object({ in_basket: z.boolean() }).parse(body);
        result = await db.rpc("set_grocery_basket", {
          p_household: household,
          p_id: id,
          p_in_basket: p.in_basket,
        });
      } else throw new ApiError(400, "Check your input.");
      if (missingFunction(result.error)) throw updateNeeded();
      if (result.error) throw result.error;
      return reply(true);
    }
    if ((req.method === "POST" && !id) || (req.method === "PATCH" && id)) {
      const p =
        resource === "items"
          ? groceryItemSchema.parse(body)
          : groceryPurchaseSchema.parse(body);
      if (id && !p.version)
        throw new ApiError(400, "Record version is required.");
      let args: Record<string, unknown> = {
        p_household: household,
        p_id: id ?? null,
        p_version: p.version ?? null,
        p_name: p.name,
        p_quantity: p.quantity,
        p_unit: p.unit,
        p_request: p.request_id,
      };
      if ("unit_price_sen" in p) {
        if (p.purchase_date > today())
          throw new ApiError(400, "Purchase date cannot be in the future.");
        args = {
          ...args,
          p_price: p.unit_price_sen,
          p_date: p.purchase_date,
          p_shopping: p.shopping_item_id ?? null,
        };
      } else
        args = {
          ...args,
          p_status: p.status,
          p_note: p.note,
          p_category: p.category ?? null,
        };
      let result = await db.rpc(
        resource === "items"
          ? "save_grocery_item_with_category"
          : "save_grocery_purchase",
        args,
      );
      // Fall back through older database versions so items can still be saved.
      if (resource === "items" && missingFunction(result.error)) {
        delete args.p_category;
        result = await db.rpc("save_grocery_item_with_note", args);
      }
      if (resource === "items" && missingFunction(result.error)) {
        if (args.p_note)
          throw new ApiError(
            503,
            "Notes need a database update. Ask the website owner to apply the shopping item notes migration.",
            "NOTES_NOT_READY",
          );
        const legacyArgs = { ...args };
        delete legacyArgs.p_note;
        result = await db.rpc("save_grocery_item", legacyArgs);
      }
      const { data, error } = result;
      if (error) throw error;
      return reply(data, id ? 200 : 201);
    }
    if (req.method === "DELETE" && id) {
      const p = z.object({ version: z.number().int().positive() }).parse(body);
      const { error } = await db.rpc(
        resource === "items"
          ? "delete_grocery_item"
          : "delete_grocery_purchase",
        { p_household: household, p_id: id, p_version: p.version },
      );
      if (error) throw error;
      return reply(true);
    }
    throw new ApiError(405, "Method not allowed.");
  } catch (error) {
    if (error instanceof ZodError)
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: error.issues[0]?.message ?? "Check your input.",
          },
        },
        { status: 400 },
      );
    if (error instanceof ApiError)
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status },
      );
    const e = error as { code?: string; message?: string };
    const known = [
      "P0001",
      "23514",
      "23503",
      "23505",
      "40001",
      "42501",
    ].includes(e.code ?? "");
    console.error("Grocery request failed", { code: e.code ?? "UNKNOWN" });
    return NextResponse.json(
      {
        error: {
          code: e.code ?? "SERVER_ERROR",
          message: known
            ? e.code === "23505"
              ? "This account or record already exists."
              : e.message
            : "Could not load or save your household. Check the connection and database setup.",
        },
      },
      { status: e.code === "42501" ? 403 : known ? 409 : 500 },
    );
  }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
