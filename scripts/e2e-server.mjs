import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import http from "node:http";
import next from "next";
process.env.GROCERY_E2E = "1";
process.env.NEXT_PUBLIC_SUPABASE_URL = "";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "";
const require = createRequire(import.meta.url);
const build = spawn(
  process.execPath,
  [require.resolve("next/dist/bin/next"), "build"],
  { stdio: "inherit", env: process.env, windowsHide: true },
);
const result = await new Promise((resolve) => {
  build.once("error", () => resolve(1));
  build.once("exit", (code) => resolve(code ?? 1));
});
if (result !== 0) process.exit(result);
const port = 3100;
const app = next({ dev: false, hostname: "127.0.0.1", port });
await app.prepare();
const server = http.createServer(app.getRequestHandler());
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, "127.0.0.1", resolve);
});
console.log(`Isolated browser test server: http://127.0.0.1:${port}`);
async function stop() {
  setTimeout(() => process.exit(0), 3000).unref();
  server.closeAllConnections();
  server.close();
  await app.close();
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
