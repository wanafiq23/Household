import test from "node:test";
import assert from "node:assert/strict";
import { sameOrigin, requestOrigin } from "../src/lib/request-origin";

function request(headers: Record<string, string>) {
  return new Request("http://localhost:3001/auth/session", { headers });
}

test("browser host and port work when Next uses an internal localhost URL", () => {
  assert.equal(
    sameOrigin(
      request({ host: "127.0.0.1:3001", origin: "http://127.0.0.1:3001" }),
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      request({ host: "localhost:3001", origin: "http://localhost:3001" }),
    ),
    true,
  );
});

test("different hosts, ports, schemes and cross-site requests are rejected", () => {
  for (const origin of [
    "http://evil.example",
    "http://127.0.0.1:3000",
    "https://127.0.0.1:3001",
    "null",
  ]) {
    assert.equal(
      sameOrigin(request({ host: "127.0.0.1:3001", origin })),
      false,
    );
  }
  assert.equal(
    sameOrigin(
      request({
        host: "127.0.0.1:3001",
        origin: "http://127.0.0.1:3001",
        "sec-fetch-site": "cross-site",
      }),
    ),
    false,
  );
});

test("HTTPS proxies preserve scheme checking without trusting forwarded hosts", () => {
  const headers = {
    host: "home.example",
    origin: "https://home.example",
    "x-forwarded-proto": "https",
  };
  assert.equal(sameOrigin(request(headers)), true);
  assert.equal(
    sameOrigin(
      request({
        ...headers,
        origin: "https://evil.example",
        "x-forwarded-host": "evil.example",
      }),
    ),
    false,
  );
  assert.equal(
    sameOrigin(request({ ...headers, "x-forwarded-proto": "https,http" })),
    false,
  );
});

test("auth requires Origin while non-browser API clients may omit it", () => {
  assert.equal(sameOrigin(request({})), false);
  assert.equal(sameOrigin(request({}), true), true);
  assert.equal(
    sameOrigin(request({ "sec-fetch-site": "cross-site" }), true),
    false,
  );
});

test("email callbacks preserve the browser origin and reject malformed hosts", () => {
  assert.equal(
    requestOrigin(request({ host: "127.0.0.1:3001" })),
    "http://127.0.0.1:3001",
  );
  assert.equal(
    requestOrigin(
      request({ host: "home.example", "x-forwarded-proto": "https" }),
    ),
    "https://home.example",
  );
  for (const host of [
    "user@other.example",
    "home.example/path",
    "home.example?query",
  ])
    assert.throws(() => requestOrigin(request({ host })));
});
