import { loadApp } from "@/lib/load-app";
export const dynamic = "force-dynamic";
export default async function Page() {
  return loadApp("shopping-list");
}
