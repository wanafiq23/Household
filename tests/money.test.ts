import test from "node:test";
import assert from "node:assert/strict";
import { parseMoney, money } from "../src/lib/money";

test("money converts decimal entry to exact integer sen", () => {
  assert.equal(parseMoney("18"), 1800);
  assert.equal(parseMoney("0.1"), 10);
  assert.equal(parseMoney(" 32.90 "), 3290);
  assert.equal(parseMoney("0.29"), 29);
  assert.equal(parseMoney("1000000.00"), 100000000);
});
test("money rejects invalid precision, negative values and unreasonable totals", () => {
  for (const input of [
    "",
    "-1",
    "0.001",
    "12x",
    "1e3",
    "NaN",
    "1,000",
    "1000000.01",
  ])
    assert.throws(() => parseMoney(input));
});
test("MYR display preserves overspending", () => {
  assert.match(money(1800), /18\.00/);
  assert.match(money(-1800), /-/);
});
