export function requestOrigin(request: Request): string {
  // Respect the incoming host and port, rather than Next's internal localhost URL.
  const internal = new URL(request.url);
  const host = request.headers.get("host") ?? internal.host;
  const protocol =
    request.headers.get("x-forwarded-proto") ?? internal.protocol.slice(0, -1);
  if (protocol !== "http" && protocol !== "https")
    throw new Error("Invalid request protocol.");
  const external = new URL(`${protocol}://${host}`);
  if (
    external.username ||
    external.password ||
    external.pathname !== "/" ||
    external.search ||
    external.hash
  )
    throw new Error("Invalid request host.");
  return external.origin;
}
export function sameOrigin(request: Request, allowMissing = false): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return allowMissing;
  try {
    return origin === requestOrigin(request);
  } catch {
    return false;
  }
}
