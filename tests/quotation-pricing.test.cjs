const assert = require("node:assert/strict");
const { test } = require("node:test");
const ts = require("typescript");
const fs = require("node:fs");
const mod = { exports: {} };
const compiled = ts.transpileModule(fs.readFileSync("src/lib/quotePricing.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
new Function("exports", compiled.outputText)(mod.exports);
const { quotePrice, sharedCostWarnings, packCost, DEFAULT_QUOTE_POLICY } = mod.exports;
const pricing = DEFAULT_QUOTE_POLICY;
const cost = (unit) => ({ source: "direct", currency: "CNY", unit, packaging: "excluded" });

for (const [style, unit, offer, target, markup, warning] of [
  ["LC101LG", 11.70, 2.85, 2.70, "1.58", null],
  ["NC401SM", 10.692, 2.31, 2.47, "1.40", "yellow"],
  ["LC401SM", 10.022, 2.05, 2.32, "1.33", "red"],
  ["JH06991", 4.53, 1.04, 1.05, "1.49", "yellow"],
]) {
  test(style + " quote target, multiplier and warning", () => {
    const value = quotePrice(unit, "CNY", offer, pricing);
    assert.equal(value.target, target);
    assert.equal(value.markup.toFixed(2), markup);
    assert.equal(value.warning, warning);
  });
}

test("same-cost NC301SM and NC401SM produce a warning at the same quantity", () => {
  const base = { qty: 1000, unit: "pc", cost: cost(10.692), tiers: [] };
  const lines = [
    { ...base, id: "NC301SM", offer_price: 2.37 },
    { ...base, id: "NC401SM", offer_price: 2.31 },
    { ...base, qty: 3000, id: "Unrelated MOQ", offer_price: 2.10 },
  ];
  assert.deepEqual([...sharedCostWarnings(lines)], ["NC301SM", "NC401SM"]);
});

test("exact thresholds, custom settings and pack cost", () => {
  assert.equal(quotePrice(10, "USD", 15, pricing).warning, null);
  assert.equal(quotePrice(10, "USD", 13.5, pricing).warning, "red");
  assert.equal(quotePrice(10, "USD", 13.51, pricing).warning, "yellow");
  assert.equal(quotePrice(10, "USD", 15, { fx: 6.5, target: 1.7, floor: 1.4 }).warning, "yellow");
  assert.equal(packCost(cost(0.63), { pcs_per_pkg: 3, packaging_cost: 0.982 }), 2.872);
  assert.equal(packCost({ ...cost(0.63), packaging: "included" }, { pcs_per_pkg: 3, packaging_cost: 0.982 }), null);
});

test("per pack accessories do not multiply by pcs or duplicate packaging",()=>{
 const t={pcs_per_pkg:3,packaging_cost:.2,accessory_cost:.4};
 assert.equal(packCost(cost(1.1),t),3.9);
 assert.equal(packCost(cost(1.1),{...t,cost_override:4}),4);
 assert.equal(packCost({...cost(1.1),packaging:"included"},{...t,packaging_cost:0}),3.7);
});
