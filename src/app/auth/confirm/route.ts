import { requestOrigin } from "@/lib/request-origin";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
export async function GET(request: NextRequest) {
  const token_hash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (
    token_hash &&
    (type === "email" || type === "recovery" || type === "signup")
  ) {
    const db = await supabaseServer();
    const { error } = await db.auth.verifyOtp({ token_hash, type });
    if (!error)
      return NextResponse.redirect(
        new URL(
          type === "recovery" ? "/reset-password" : "/shopping-list",
          requestOrigin(request),
        ),
      );
  }
  return NextResponse.redirect(
    new URL("/login?error=confirmation", requestOrigin(request)),
  );
}
