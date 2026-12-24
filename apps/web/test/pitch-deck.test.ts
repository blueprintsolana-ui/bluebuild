import assert from "node:assert/strict";
import { test } from "node:test";

import { costRows, partsHeadline, runSize, shortSpec } from "../lib/pitch-deck.ts";

test("tooling is shared across each run and runs are ordered by size", () => {
  const rows = costRows([{ volume: "10,000 units", unit_cost_usd: 18 }, { volume: "1,000 units", unit_cost_usd: 30 }], 25_000);
  assert.deepEqual(rows.map((row) => [row.volume, row.tooling, row.total]), [["1,000 units", 25, 55], ["10,000 units", 2.5, 20.5]]);
  assert.equal(costRows([{ volume: "small batch", unit_cost_usd: 30 }], 25_000)[0].total, 30);
  assert.deepEqual(["10k", "1,000 units", "pilot"].map(runSize), [10_000, 1_000, null]);
});

test("headlines only state what is known", () => {
  assert.equal(partsHeadline([{ count: 2, cost_usd: 5 }, { count: 1 }]), "3 parts, $5.00 in total");
  assert.equal(partsHeadline([{ count: 1 }]), "1 part");
  assert.ok(shortSpec("word ".repeat(60)).length <= 111);
});
