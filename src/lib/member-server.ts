import "server-only";
import type { Context } from "./server";
import type { HouseholdMember } from "./grocery";
export function missingProfiles(error: { code?: string } | null) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}
export async function householdMembers(
  ctx: Context,
): Promise<{ members: HouseholdMember[]; ready: boolean }> {
  const { data, error } = await ctx.db
    .from("household_members")
    .select("user_id,role")
    .eq("household_id", ctx.household);
  if (error) throw error;
  const ids = data.map((m) => String(m.user_id));
  const result = await ctx.db
    .from("member_profiles")
    .select("user_id,username")
    .in("user_id", ids);
  if (result.error && !missingProfiles(result.error)) throw result.error;
  const profiles = new Map(
    (result.data ?? []).map((p) => [String(p.user_id), String(p.username)]),
  );
  return {
    ready: !result.error,
    members: data.map((m) => ({
      user_id: String(m.user_id),
      role: String(m.role),
      username: profiles.get(String(m.user_id)) ?? null,
    })),
  };
}
