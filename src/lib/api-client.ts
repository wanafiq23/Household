export class RequestError extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
export async function request(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json();
  if (!res.ok)
    throw new RequestError(
      typeof json.error === "string"
        ? json.error
        : (json.error?.message ?? "Could not save your changes."),
      json.error?.code,
    );
  return json.data;
}
