const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

function load(name, replacements = {}) {
  const source = readFileSync(path.join(__dirname, "../src/app/api/ask-erp", name + ".ts"), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const result = {};
  new Function("exports", "require", outputText)(result, key => replacements[key] ?? require(key));
  return result;
}

test("Ask ERP preserves provider selection boundaries and validates AI output", async t => {
  t.mock.method(global, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    assert.match(url, /dashscope\.aliyuncs\.com/);
    assert.equal(body.enable_thinking, false);
    assert.match(body.messages[1].content, /<PO_1>/);
    assert.doesNotMatch(body.messages[1].content, /4500100101/);
    return Response.json({ choices: [{ message: { content: "1" } }] });
  });
  const original = Object.fromEntries(["VERCEL", "OPENAI_API_KEY", "DASHSCOPE_API_KEY", "ASK_ERP_QWEN_WORKSPACE"]
    .map(key => [key, process.env[key]]));
  try {
    Object.assign(process.env, { VERCEL: "1", OPENAI_API_KEY: "fake", DASHSCOPE_API_KEY: "fake" });
    delete process.env.ASK_ERP_QWEN_WORKSPACE;
    const provider = load("provider");
    const req = country => new Request("http://localhost", { headers: country ? { "x-vercel-ip-country": country } : {} });
    assert.deepEqual(provider.availableModes(req("KR")), ["openai", "qwen", "direct"]);
    assert.deepEqual(provider.availableModes(req("CN")), ["qwen", "direct"]);
    assert.deepEqual(provider.availableModes(req()), ["qwen", "direct"]);
    const question = "PO 4500100101 的发票在哪里？";
    assert.deepEqual(provider.poCandidates(question), ["4500100101"]);
    assert.equal(await provider.interpretPO("qwen", question, provider.poCandidates(question)), "4500100101");
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("Ask ERP checks permissions and supports direct lookup with no AI credentials", async () => {
  class ApiIdentityError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const checks = [];
  let permissions = [];
  const provider = load("provider");
  const route = load("route", {
    "next/server": { NextResponse: { json: (data, init) => Response.json(data, init) } },
    "@/lib/apiIdentity": { ApiIdentityError, getApiIdentity: async () => ({ role: "staff", permissions }) },
    "./provider": { ...provider, availableModes: () => ["direct"] },
    "./style-history": { lookupStyleHistory: async (style) => [{ buyerStyle: style, poNo: "4500100101" }] },
    "./trace": { tracePO: async (number, access) => {
      checks.push({ number, access });
      return { po: { number } };
    } },
  });
  const post = (question, mode = "openai") => route.POST(new Request("http://localhost", {
    method: "POST", body: JSON.stringify({ question, mode }),
  }));
  assert.equal((await post("4500100101")).status, 403);
  assert.equal((await post("MK23", "style")).status, 403);
  permissions = ["menu.ask.view", "shipment.view"];
  const styleResponse = await post("ＭＫ２３", "style");
  assert.deepEqual(await styleResponse.json(), {
    style: "MK23", orders: [{ buyerStyle: "MK23", poNo: "4500100101" }],
  });
  assert.equal((await post("PO 4500100101과 4500100102")).status, 400);
  const response = await post("PO ４５００１００１０１ 的发票在哪里？");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).mode, "direct");
  assert.deepEqual(checks, [{
    number: "4500100101", access: { shipment: true, invoice: false, packing: false },
  }]);
});

test("Style history matches Buyer and JM styles without double counting PO lines", async () => {
  const order = { po_no: "PO-7", buyer_name: "Buyer", order_date: "2026-10-01", status: "CONFIRMED", currency: "USD" };
  const line = { id: "1", buyer_style_no: "MK_23", jm_style_no: "JC01808", qty: 10, qty_cancelled: 2, unit_price: 0.985, amount: 9.85, po_headers: order };
  const queries = [];
  const amountSource = readFileSync(path.join(__dirname, "../src/lib/poAmounts.ts"), "utf8");
  const amounts = {};
  new Function("exports", ts.transpileModule(amountSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(amounts);
  const history = load("style-history", {
    "@/lib/poAmounts": amounts,
    "@/lib/dashboardShipping": {
      isCompletedDashboardShipment: shipment => !shipment.is_deleted && shipment.status === "SHIPPED",
    },
    "@/lib/supabaseAdmin": { supabaseAdmin: { from: (table) => ({
      select() { return this; }, in() { return this; }, or() { return this; }, order() { return this; },
      ilike(column, pattern) { this.column = column; queries.push([column, pattern]); return this; },
      limit() {
        if (table === "shipment_lines") {
          return Promise.resolve({ data: [
            { po_line_id: "1", shipped_qty: 2, shipments: { status: "SHIPPED" } },
            { po_line_id: "1", shipped_qty: 3, shipments: { status: "SHIPPED" } },
            { po_line_id: "1", shipped_qty: 3, shipments: { status: "CONFIRMED" } },
            { po_line_id: "1", shipped_qty: 3, shipments: { status: "CANCELLED" } },
            { po_line_id: "3", shipped_qty: 5, shipments: { status: "SHIPPED" } },
          ] });
        }
        return Promise.resolve({ data: this.column === "buyer_style_no"
          ? [line, { ...line, id: "2", po_headers: { ...order, is_deleted: true } }]
          : [line, { ...line, id: "3", amount: null, qty: 5, unit_price_precise: 2.105, po_headers: { ...order, po_no: "PO-8", order_date: "2026-11-01", currency: "CNY" } }] });
      },
    }) } },
  });
  const rows = await history.lookupStyleHistory("MK_23");
  assert.deepEqual(queries, [["buyer_style_no", "MK\\_23"], ["jm_style_no", "MK\\_23"]]);
  assert.deepEqual(rows.map(({ shippedQty, pendingQty, cancelledQty }) => [shippedQty, pendingQty, cancelledQty]), [[5, 0, 0], [5, 3, 2]]);
  assert.deepEqual(rows.map(({ poNo, qty, amount, currency }) => ({ poNo, qty, amount, currency })), [
    { poNo: "PO-8", qty: 5, amount: 10.53, currency: "CNY" },
    { poNo: "PO-7", qty: 10, amount: 9.85, currency: "USD" },
  ]);
});
