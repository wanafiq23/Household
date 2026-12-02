import { configured } from "@/lib/supabase/server";
import { Login } from "@/components/login";
export const dynamic = "force-dynamic";
export default function Page() {
  return <Login configured={configured()} mode="password" />;
}
