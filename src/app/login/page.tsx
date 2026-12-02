import { configured } from "@/lib/supabase/server";
import { Login } from "@/components/login";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <Login
      configured={configured()}
      confirmationError={(await searchParams).error === "confirmation"}
    />
  );
}
