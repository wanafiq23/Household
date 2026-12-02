import { redirect } from "next/navigation";
import { configured } from "./supabase/server";
import { ApiError, context } from "./server";
import { grocerySnapshot } from "./grocery-server";
import { GroceryApp } from "@/components/grocery-app";
export async function loadApp(section: string) {
  if (!configured()) redirect("/login");
  let ctx;
  try {
    ctx = await context();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    if (error instanceof ApiError && error.code === "NO_HOUSEHOLD")
      redirect("/household");
    throw error;
  }
  const data = await grocerySnapshot(ctx);
  return <GroceryApp initial={data} section={section} />;
}
