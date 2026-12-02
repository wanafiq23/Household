import "server-only";
import { supabaseServer } from "./supabase/server";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "REQUEST_FAILED",
  ) {
    super(message);
  }
}

export async function context() {
  const db = await supabaseServer();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user)
    throw new ApiError(401, "Please sign in to continue.", "UNAUTHENTICATED");
  const { data: membership, error: memberError } = await db
    .from("household_members")
    .select("household_id, role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (memberError) throw memberError;
  if (!membership)
    throw new ApiError(
      403,
      "Your account has no household. Ask the household owner to add you.",
      "NO_HOUSEHOLD",
    );
  return {
    db,
    user,
    household: String(membership.household_id),
    role: String(membership.role),
  };
}
export type Context = Awaited<ReturnType<typeof context>>;
