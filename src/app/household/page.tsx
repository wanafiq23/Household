import { redirect } from "next/navigation";
import { supabaseServer, configured } from "@/lib/supabase/server";
import { HouseholdSetup } from "@/components/household-setup";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (!configured()) redirect("/login");
  const db = await supabaseServer();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data, error } = await db
    .from("household_members")
    .select("household_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (data) redirect("/shopping-list");
  return <HouseholdSetup email={user.email ?? ""} />;
}
