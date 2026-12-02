import { NextRequest, NextResponse } from "next/server";
import { supabaseServer, configured } from "@/lib/supabase/server";
import { sameOrigin } from "@/lib/request-origin";
import { usernameSchema } from "@/lib/grocery";
export async function POST(request: NextRequest) {
  const reply = (body: unknown, status = 200) =>
    NextResponse.json(body, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (!sameOrigin(request))
    return reply({ error: "Invalid request origin." }, 403);
  if (!configured())
    return reply(
      {
        error:
          "The website owner needs to connect Supabase before you can sign in.",
      },
      503,
    );
  if (Number(request.headers.get("content-length") ?? 0) > 10000)
    return reply({ error: "Request is too large." }, 413);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object")
    return reply({ error: "Invalid request." }, 400);
  const db = await supabaseServer();
  const username =
    body.action === "register" || body.action === "username"
      ? usernameSchema.safeParse(body.username)
      : null;
  if (username && !username.success)
    return reply(
      { error: "Use a username with 3-24 letters, numbers or underscores." },
      400,
    );
  async function saveUsername(userId: string, value: string) {
    const { error } = await db
      .from("member_profiles")
      .upsert(
        {
          user_id: userId,
          username: value,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
    if (error)
      return reply(
        {
          account_created: true,
          error:
            error.code === "23505"
              ? "That username is already in use. Choose another."
              : "Your account is created, but the username could not be saved. Try again or contact the website owner.",
        },
        error.code === "23505" ? 409 : 503,
      );
    return reply({ ok: true });
  }
  if (body.action === "username" && username?.success) {
    const {
      data: { user },
      error,
    } = await db.auth.getUser();
    if (error || !user) return reply({ error: "Sign in first." }, 401);
    return saveUsername(user.id, username.data);
  }
  if (body.action === "logout") {
    const { error } = await db.auth.signOut();
    return reply(
      error ? { error: "Could not sign out. Try again." } : { ok: true },
      error ? 500 : 200,
    );
  }
  if (body.action === "password") {
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) return reply({ error: "Sign in first." }, 401);
    if (
      typeof body.password !== "string" ||
      body.password.length < 6 ||
      body.password.length > 128
    )
      return reply(
        { error: "Use a password between 6 and 128 characters." },
        400,
      );
    const { error } = await db.auth.updateUser({ password: body.password });
    return reply(
      error
        ? { error: "Could not change your password. Sign in again and retry." }
        : { ok: true },
      error ? 400 : 200,
    );
  }
  if (
    typeof body.email !== "string" ||
    !/^\S+@\S+\.\S+$/.test(body.email.trim()) ||
    body.email.length > 254
  )
    return reply({ error: "Enter a valid email address." }, 400);
  if (body.action === "forgot") {
    return reply(
      {
        error:
          "Email password resets are unavailable. Contact the website owner for help recovering your account.",
      },
      400,
    );
  }
  if (
    !["login", "register"].includes(body.action) ||
    typeof body.password !== "string" ||
    body.password.length > 128 ||
    body.password.length < (body.action === "register" ? 6 : 1)
  )
    return reply(
      {
        error:
          "Enter your email and password. New passwords need at least 6 characters.",
      },
      400,
    );
  const credentials = { email: body.email.trim(), password: body.password };
  if (body.action === "register") {
    const { data, error } = await db.auth.signUp({
      ...credentials,
      options: {
        emailRedirectTo: new URL(
          "/auth/callback",
          request.headers.get("origin")!,
        ).toString(),
      },
    });
    if (error)
      return reply(
        {
          error:
            error.status === 429
              ? "Too many attempts. Try again in a few minutes."
              : "Could not create the account. Check your details or try signing in.",
        },
        400,
      );
    if (data.session && data.user && username?.success)
      return saveUsername(data.user.id, username.data);
    return reply(
      data.session
        ? { ok: true }
        : {
            message:
              "Try signing in with your email and password. If you cannot sign in, contact the website owner.",
          },
    );
  }
  const { error } = await db.auth.signInWithPassword(credentials);
  if (error)
    console.error("Sign-in failed", { code: error.code, status: error.status });
  return reply(
    error
      ? {
          error:
            error.code === "email_not_confirmed"
              ? "This account needs confirmation. Contact the website owner for help."
              : error.status === 429
                ? "Too many attempts. Try again in a few minutes."
                : error.code === "invalid_credentials"
                  ? "The email or password is incorrect."
                  : "Cannot reach the sign-in service. Try again shortly.",
        }
      : { ok: true },
    error ? (error.status === 0 ? 503 : 401) : 200,
  );
}
