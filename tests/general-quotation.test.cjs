const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  ts = require("typescript");
const React = require("react"),
  { renderToStaticMarkup } = require("react-dom/server");
const Q = "11111111-1111-4111-8111-111111111111",
  V = "22222222-2222-4222-8222-222222222222",
  U = "33333333-3333-4333-8333-333333333333",
  L = "44444444-4444-4444-8444-444444444444",
  C = "55555555-5555-4555-8555-555555555555",
  B = "66666666-6666-4666-8666-666666666666";
let actor, tables, rpcs, queries, rpcFailure, objects, storageCalls;
class Query {
  constructor(t) {
    this.t = t;
    this.filters = [];
    queries.push(t);
  }
  select() {
    return this;
  }
  eq(k, v) {
    this.filters.push((r) => r[k] === v);
    return this;
  }
  in(k, v) {
    this.filters.push((r) => v.includes(r[k]));
    return this;
  }
  is(k, v) {
    return this.eq(k, v);
  }
  not(k, o, v) {
    this.filters.push((r) => r[k] !== v);
    return this;
  }
  ilike(k, v) {
    const s = v.replaceAll("%", "").toLowerCase();
    this.filters.push((r) =>
      String(r[k] || "")
        .toLowerCase()
        .includes(s),
    );
    return this;
  }
  order(k, o) {
    this.sort = [k, o?.ascending === false ? -1 : 1];
    return this;
  }
  limit(n) {
    this.max = n;
    return this;
  }
  maybeSingle() {
    this.one = true;
    return this;
  }
  then(resolve, reject) {
    try {
      let rows = (tables[this.t] || []).filter((r) =>
        this.filters.every((f) => f(r)),
      );
      if (this.sort) {
        const [k, dir] = this.sort;
        rows.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * dir);
      }
      if (this.max) rows = rows.slice(0, this.max);
      return Promise.resolve({
        data: this.one
          ? structuredClone(rows[0] || null)
          : structuredClone(rows),
        error: null,
      }).then(resolve, reject);
    } catch (e) {
      return Promise.reject(e).then(resolve, reject);
    }
  }
}
const db = {
  from: (t) => new Query(t),
  rpc: async (name, args) => {
    rpcs.push({ name, args });
    return rpcFailure
      ? { error: rpcFailure }
      : {
          data: {
            id: Q,
            quotation_id: Q,
            quotation_no: "Q-2611-0001",
            version_id: V,
            version_no: 2,
            revision: (args.p_revision || 0) + 1,
            status: args.p_action === "sent" ? "SENT" : "DRAFT",
          },
          error: null,
        };
  },
  storage: {
    from: (bucket) => ({
      download: async (filePath) => {
        storageCalls.push({ type: "download", bucket, path: filePath });
        return {
          data: new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGeYAAAAASUVORK5CYII=", "base64")]),
          error: null,
        };
      },
      createSignedUploadUrl: async (p, opts) => {
        storageCalls.push({ type: "upload", bucket, path: p, opts });
        return { data: { token: "test-token" }, error: null };
      },
      list: async (dir, { search }) => ({
        data: objects
          .filter((f) => f.path === dir + "/" + search)
          .map((f) => ({
            name: search,
            metadata: { size: f.size, mimetype: f.type },
          })),
        error: null,
      }),
      createSignedUrl: async (p, ttl, opts) => {
        storageCalls.push({ type: "read", bucket, path: p, ttl, opts });
        return {
          data: { signedUrl: "https://example.invalid/file" },
          error: null,
        };
      },
    }),
  },
};
class NR {
  static json(body, o) {
    return { body, status: o?.status || 200 };
  }
  static redirect(url, o) {
    return new Response(null, {
      status: 307,
      headers: { Location: url, ...o?.headers },
    });
  }
}
const cache = {};
function load(name) {
  if (cache[name]) return cache[name].exports;
  const m = { exports: {} };
  cache[name] = m;
  const filename = path.resolve(__dirname, "..", name),
    js = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText;
  const req = (s) =>
    s === "@/lib/supabaseAdmin"
      ? { supabaseAdmin: db }
      : s === "@/lib/apiIdentity"
        ? {
            getApiIdentity: async () => {
              if (!actor) {
                const e = new Error("Not authenticated");
                e.status = 401;
                throw e;
              }
              return actor;
            },
          }
        : s === "next/server"
          ? { NextResponse: NR }
          : s.includes("PrintButton")
            ? {
                __esModule: true,
                default: () => React.createElement("button", {}, "Print"),
              }
            : s.startsWith("@/")
              ? load("src/" + s.slice(2) + ".ts")
              : require(s);
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, {
    filename,
  })(req, m, m.exports);
  return m.exports;
}
const rules = load("src/lib/generalQuoteRules.ts"),
  server = load("src/lib/generalQuoteServer.ts"),
  route = load("src/app/api/quotations/[id]/route.ts"),
  create = load("src/app/api/quotations/create/route.ts"),
  fromCosting = load("src/app/api/quotations/create-from-costing/route.ts"),
  tiers = load("src/app/api/quotations/[id]/tiers/route.ts"),
  excel = load("src/app/api/quotations/[id]/excel/route.ts"),
  pdf = load("src/app/quotations/[id]/pdf/page.tsx"),
  files = load("src/app/api/quotations/[id]/files/route.ts"),
  evidence = load("src/app/api/quotations/[id]/cost-evidence/route.ts"),
  list = load("src/app/api/quotations/list/route.ts"),
  remove = load("src/app/api/quotations/delete/route.ts"),
  bootstrap = load("src/app/api/quotations/bootstrap/route.ts");
test("quotation validity uses six calendar months and clamps month ends", async () => {
  for (const [start, end] of [["2026-12-16","2027-06-16"],["2026-08-31","2027-02-28"],["2027-08-31","2028-02-29"],["2028-02-29","2028-08-29"],["2026-03-31","2026-09-30"],["",""]])
    assert.equal(rules.defaultQuoteExpiry(start),end);
});
function document() {
  return {
    header: {
      buyer_id: B,
      buyer_name: "Buyer A",
      subject: "Offer",
      quotation_date: "2026-11-01",
      received_at: "2026-11-01",
      valid_until: "",
      currency: "USD",
      incoterm: "FOB",
      remarks: "Buyer note",
    },
    lines: [
      {
        id: L,
        style_no: "C1",
        description: "Collar",
        qty: 100,
        unit: "pc",
        offer_price: 12.5,
        target_price: 10,
        remarks: "",
        costing_id: C,
        internal: {},
        tiers: [],
      },
    ],
    requires_review: false,
    source_note: "",
  };
}
function fixture() {
  actor = {
    user: { id: U, email: "staff@example.com" },
    permissions: [
      "dev.costings.view",
      "dev.costings.create",
      "dev.costings.edit",
      "dev.costings.delete",
    ],
  };
  rpcs = [];
  queries = [];
  rpcFailure = null;
  objects = [];
  storageCalls = [];
  const d = rules.normalizeQuote(document());
  d.lines[0].internal = {
    costing_snapshot: {
      id: C,
      version: 3,
      offer_usd: 12.5,
      fx_cny_per_usd: 7.2,
      target_margin_pct: 20,
    },
  };
  tables = {
    quotation_headers: [
      {
        id: Q,
        quotation_no: "Q-2611-0001",
        archived_at: null,
        status: "DRAFT",
        buyer_name: "Changed live label",
      },
    ],
    quotation_versions: [
      {
        id: V,
        quotation_id: Q,
        version_no: 1,
        status: "DRAFT",
        document: d,
        revision: 4,
        header_snapshot: {
          buyer_id: B,
          buyer_name: "Buyer A",
          quotation_date: "2026-11-01",
          currency: "USD",
        },
      },
    ],
    quotation_lines: [],
    quotation_items: [],
    quotation_variants: [],
    quotation_variant_lines: [],
    quotation_line_attachments: [],
    quotation_line_keys: [{ id: L, quotation_id: Q }],
    companies: [
      {
        id: B,
        code: "BUY",
        company_type: "BUYER",
        company_name: "Buyer A",
        is_deleted: false,
      },
    ],
    costing_headers: [
      {
        id: C,
        style_no: "C1",
        version: 3,
        offer_usd: 12.5,
        offer_price_usd: 9,
        fx_cny_per_usd: 7.2,
        target_margin_pct: 20,
        buyer_id: B,
        is_deleted: false,
        updated_at: "2026-11-01T01:00:00Z",
      },
    ],
  };
  return d;
}
const ctx = { params: { id: Q } },
  req = (b) => ({ json: async () => b }),
  saveBody = (d) => ({ document: d || document(), version_id: V, revision: 4 });

test('legacy headers without lines can be repaired in a reviewed Draft, never printed as empty offers',async()=>{fixture();tables.quotation_versions[0].document=null;tables.quotation_versions[0].revision=0;const s=await server.readQuote(Q,V);assert.equal(s.document.lines.length,0);assert.equal(s.document.requires_review,true);assert.equal(s.sources[0].key,'empty');assert.throws(()=>rules.commercialQuote(s.document,'Q1',1,'DRAFT'));});
test('XLSX preserves raw precision and PDF displays cents',async()=>{fixture();tables.quotation_versions[0].document.lines[0].offer_price=12.345678;const r=await excel.GET(new Request('http://test'),ctx),Workbook=require('exceljs').Workbook,w=new Workbook();await w.xlsx.load(Buffer.from(await r.arrayBuffer()));assert.equal(w.worksheets[0].getCell('H9').value,12.345678);const html=renderToStaticMarkup(await pdf.default({params:{id:Q},searchParams:{version_id:V}}));assert.match(html,/12\.35/);});
test("normalization validates quantities and preserves saved unit-price precision", () => {
  const d = document();
  d.lines[0].offer_price = 1.234567;
  assert.equal(rules.normalizeQuote(d).lines[0].offer_price, 1.234567);
  for (const edit of [
    (x) => (x.lines[0].qty = -1),
    (x) => (x.lines[0].offer_price = -1),
    (x) => (x.header.quotation_date = "2026-02-31"),
    (x) => x.lines.push({ ...x.lines[0] }),
    (x) => (x.lines[0].qty = 1.5),
    (x) => (x.lines[0].offer_price = true),
  ]) {
    const a = document();
    edit(a);
    assert.throws(() => rules.normalizeQuote(a));
  }
});
test("target price is never substituted for missing final offer", () => {
  const d = document();
  d.lines[0].offer_price = null;
  const n = rules.normalizeQuote(d);
  assert.equal(n.lines[0].target_price, 10);
  assert.throws(() => rules.assertQuoteReady(n), /최종/);
});
test("anonymous cannot read, create, save, delete, bootstrap, export or upload", async () => {
  fixture();
  actor = null;
  for (const call of [
    () => route.GET(new Request("http://test"), ctx),
    () => route.PUT(req(saveBody()), ctx),
    () => create.POST(req({})),
    () => remove.POST(req({ id: Q })),
    () => bootstrap.GET(),
    () => excel.GET(new Request("http://test"), ctx),
    () => files.POST(req({}), ctx),
  ])
    assert.equal((await call()).status, 401);
  assert.equal(queries.length, 0);
  assert.equal(rpcs.length, 0);
});
test("view-only caller cannot mutate any quotation path", async () => {
  fixture();
  actor.permissions = ["dev.costings.view"];
  assert.equal((await route.PUT(req(saveBody()), ctx)).status, 403);
  assert.equal((await fromCosting.POST(req({ costing_id: C }))).status, 403);
  assert.equal((await route.DELETE(req({}), ctx)).status, 403);
  assert.equal((await files.POST(req({}), ctx)).status, 403);
  assert.equal(rpcs.length, 0);
});
test("one detail GET returns consistent header, lines, versions and files for UI", async () => {
  fixture();
  const r = await route.GET(new Request("http://test"), ctx);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.deepEqual(r.body.lines, r.body.document.lines);
  assert.equal(r.body.header.buyer_name, "Buyer A");
  assert.equal(r.body.revision, 4);
});
test("flat old header save is rejected instead of false success", async () => {
  fixture();
  assert.equal((await route.PUT(req({ subject: "Changed" }), ctx)).status, 409);
  assert.equal(rpcs.length, 0);
});
test("full save preserves server costing snapshot and ignores client internal data and status", async () => {
  fixture();
  const d = document();
  d.lines[0].internal = { costing_snapshot: { version: 99 } };
  const r = await route.PUT(req({ ...saveBody(d), status: "DRAFT" }), ctx);
  assert.equal(r.status, 200);
  assert.equal(rpcs.length, 1);
  assert.equal(rpcs[0].args.p_action, "save");
  assert.equal(rpcs[0].args.p_actor, U);
  assert.equal(
    rpcs[0].args.p_document.lines[0].internal.costing_snapshot.version,
    3,
  );
});
test("invalid line rejects entire save before any write", async () => {
  fixture();
  const d = document();
  d.lines[0].qty = 0;
  assert.equal((await route.PUT(req(saveBody(d)), ctx)).status, 400);
  assert.equal(rpcs.length, 0);
});
test("conflict and foreign-ID SQL errors propagate as 409 without partial fallback", async () => {
  fixture();
  for (const code of ["40001", "55000"]) {
    rpcFailure = { code, message: "conflict" };
    assert.equal((await route.PUT(req(saveBody()), ctx)).status, 409);
  }
  assert.equal(
    rpcs.every((x) => x.name === "quotation_write"),
    true,
  );
});
test("old tier API cannot change a foreign tier or allow negative price", async () => {
  fixture();
  assert.equal(
    (
      await tiers.PUT(
        req({ updates: [{ tier_id: "foreign", unit_price: -5 }] }),
        ctx,
      )
    ).status,
    409,
  );
  assert.equal(rpcs.length, 0);
});
test("Costing creation copies actual saved offer, version, FX and margin, not fixed v1", async () => {
  fixture();
  const r = await fromCosting.POST(req({ costing_id: C }));
  assert.equal(r.status, 200);
  const l = rpcs[0].args.p_document.lines[0];
  assert.equal(l.offer_price, 12.5);
  assert.equal(l.internal.costing_snapshot.version, 3);
  assert.equal(l.internal.costing_snapshot.fx_cny_per_usd, 7.2);
  assert.equal(l.internal.costing_snapshot.target_margin_pct, 20);
});
test("Costing detail and photo follow the quote, draft edits stay internal and do not reprice", async () => {
  fixture();
  const h = tables.costing_headers[0];
  Object.assign(h, { total_cost_local: 0, total_cost_usd: 0, remarks: "secret supplier", offer_usd: 1.4126 });
  const row = { costing_id: C, qty: 1, unit_cost: 0, is_deleted: false };
  tables.costing_material_lines = [{ ...row, id: L, material_name: "제품", unit_cost_cny: 4.5 }];
  tables.costing_operation_lines = [
    { ...row, id: U, operation_name: "포장", unit_cost_cny: 0.30 },
    { ...row, id: B, operation_name: "카드", unit_cost_cny: 0.25 },
    { ...row, id: Q, operation_name: "old", unit_cost_cny: 50, is_deleted: true },
  ];
  const photo = "https://example.invalid/primary.webp";
  tables.costing_images = [
    { costing_id: C, image_url: "https://example.invalid/second.webp", sort_order: 0 },
    { costing_id: C, image_url: photo, sort_order: 1, is_primary: true },
  ];
  const copy = await server.copyCosting(C);
  assert.equal(copy.image_url, photo);
  assert.equal(copy.cost.unit, 5.05);
  assert.equal(copy.cost.items.length, 3);
  const key = copy.cost.items.find(i => i.name === "포장").id;
  const input = { ...document(), lines: [copy] };
  copy.cost.adjustments = { [key]: 0.2 };
  copy.cost.unit = 999;
  const v1 = await server.prepareQuote(input);
  assert.equal(v1.lines[0].cost.unit, 4.95);
  assert.equal(v1.lines[0].image_url, photo);
  tables.costing_operation_lines[0].unit_cost_cny = 99;
  tables.costing_images = [];
  const edit = structuredClone(v1);
  edit.lines[0].cost.adjustments[key] = 0.5;
  const v2 = await server.prepareQuote(edit, v1);
  assert.equal(v2.lines[0].cost.unit, 5.25);
  assert.equal(v2.lines[0].offer_price, 1.4126);
  assert.equal(v1.lines[0].cost.unit, 4.95);
  assert.equal(v2.lines[0].image_url, photo);
  const output = rules.commercialQuote(v2, "TEST", 2, "DRAFT");
  assert.doesNotMatch(JSON.stringify(output), /secret supplier|포장|adjustments/);
  for (const bad of [{ forged: 1 }, { [key]: -1 }, { [key]: "free" }]) {
    edit.lines[0].cost.adjustments = bad;
    await assert.rejects(server.prepareQuote(edit, v1), /조정 단가/);
  }
  edit.lines[0].cost.adjustments = {};
  assert.equal((await server.prepareQuote(edit, v1)).lines[0].cost.unit, 5.05);
  await assert.rejects(server.prepareQuote(input), /변경/);
});

test("Costing WebP photo embeds in the buyer workbook as PNG", async () => {
  fixture();
  const old = process.env.NEXT_PUBLIC_SUPABASE_URL, fetchBefore = global.fetch;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://storage.invalid";
    const photo = "https://storage.invalid/storage/v1/object/public/costing-images/costings/a.webp";
    tables.quotation_versions[0].document.lines[0].image_url = photo;
    const bytes = await require("sharp")({ create: { width: 6, height: 5, channels: 3, background: "red" } }).webp().toBuffer();
    global.fetch = async url => {
      assert.equal(String(url), photo);
      return new Response(bytes, {headers: {"content-type":"image/webp"}});
    };
    const response = await excel.GET(new Request("http://test"), ctx);
    const workbook = new (require("exceljs").Workbook)();
    await workbook.xlsx.load(await response.arrayBuffer());
    assert.equal(workbook.getWorksheet("Quotation").getImages().length, 1);
  } finally {
    global.fetch = fetchBefore;
    if (old == null) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = old;
  }
});
test("ambiguous Style No cannot silently choose a random costing version", async () => {
  fixture();
  tables.costing_headers.push({
    ...tables.costing_headers[0],
    id: B,
    version: 4,
  });
  assert.equal((await fromCosting.POST(req({ style_no: "C1" }))).status, 409);
  assert.equal(rpcs.length, 0);
});
test("changed Costing snapshot between selection and save is rejected", async () => {
  fixture();
  const d = document();
  d.lines[0].id = B;
  d.lines[0].internal = { costing_snapshot: { version: 2, updated_at: "old" } };
  await assert.rejects(server.prepareQuote(d), /Costing이 변경/);
});
test("manual create keeps target separate and uses stable line IDs", async () => {
  fixture();
  const r = await create.POST(
    req({
      buyer_id: B,
      received_at: "2026-11-01",
      lines: [{ style_no: "C1", qty: 100, target_price: 10 }],
    }),
  );
  assert.equal(r.status, 200);
  const d = rpcs[0].args.p_document;
  assert.equal(d.header.valid_until, "2027-05-01");
  assert.ok(rules.UUID.test(d.lines[0].id));
  assert.equal(d.lines[0].offer_price, null);
  assert.equal(d.header.buyer_name, "Buyer A");
});
test("custom offer expiry survives a draft save", async () => {
  fixture();
  const d = document();
  d.header.valid_until = "2026-12-15";
  await server.writeQuote("save", {user: {id:U}}, Q,V,1,d);
  assert.equal(rpcs[0].args.p_document.header.valid_until,"2026-12-15");
});
test("archive and restore always use soft RPC operations", async () => {
  fixture();
  await route.DELETE(req({}), ctx);
  await route.PATCH(req({ action: "restore" }), ctx);
  assert.deepEqual(
    rpcs.map((r) => r.args.p_action),
    ["archive", "restore"],
  );
});
test("mark-sent rejects blank prices, unresolved legacy source and invalid tiers", async () => {
  fixture();
  tables.quotation_versions[0].document.lines[0].offer_price = null;
  assert.equal(
    (await route.POST(req({ action: "sent", version_id: V, revision: 4 }), ctx))
      .status,
    409,
  );
  assert.equal(rpcs.length, 0);
});
test("revision links exact source and preserves full document snapshot", async () => {
  const d = fixture();
  const r = await route.POST(
    req({
      action: "revise",
      version_id: V,
      revision: 4,
      note: "Buyer requests",
    }),
    ctx,
  );
  assert.equal(r.status, 200);
  assert.equal(rpcs[0].args.p_version, V);
  assert.deepEqual(rpcs[0].args.p_document, d);
  assert.equal(rpcs[0].args.p_note, "Buyer requests");
});
test("commercial shape explicitly excludes target, internal costing, FX and margin", () => {
  const d = fixture(),
    c = rules.commercialQuote(d, "Q1", 1, "SENT"),
    s = JSON.stringify(c);
  assert.equal(c.lines[0].amount, 1250);
  for (const k of [
    "internal",
    "target_price",
    "costing_snapshot",
    "margin",
    "fx_cny",
  ])
    assert.ok(!s.includes(k));
});
test("actual XLSX and PDF match saved buyer price and omit internal costs/margin", async () => {
  fixture();
  const response = await excel.GET(new Request("http://test"), ctx);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /spreadsheetml/);
  const Workbook = require("exceljs").Workbook,
    w = new Workbook();
  await w.xlsx.load(Buffer.from(await response.arrayBuffer()));
  const sh = w.worksheets[0];
  assert.equal(sh.getCell("H9").value, 12.5);
  assert.equal(sh.getCell("I9").value, 1250);
  const text = JSON.stringify(sh.getSheetValues());
  assert.ok(!text.includes("costing_snapshot"));
  const html = renderToStaticMarkup(
    await pdf.default({ params: { id: Q }, searchParams: { version_id: V } }),
  );
  assert.match(html, /12\.5/);
  assert.match(html, /1250\.00/);
  assert.ok(!html.includes("Changed live label"));
  assert.ok(!html.includes("COST"));
  assert.ok(!html.includes("M%"));
});
test("legacy sources use existing base prices and flag conflicting items instead of merging", async () => {
  fixture();
  tables.quotation_versions[0].document = null;
  tables.quotation_versions[0].revision = 0;
  tables.quotation_lines = [
    {
      id: L,
      quotation_id: Q,
      style_no: "C1",
      qty: 100,
      offer_usd: 12.5,
      is_deleted: false,
    },
  ];
  tables.quotation_items = [
    { id: C, quotation_id: Q, style_no: "OLD", is_deleted: false },
  ];
  const s = await server.readQuote(Q, V);
  assert.equal(s.sources.length, 2);
  assert.equal(s.document.lines[0].offer_price, 12.5);
  assert.equal(s.document.requires_review, true);
  await assert.rejects(
    async () => rules.commercialQuote(s.document, "Q1", 1, "SENT"),
    /출처/,
  );
  assert.equal((await route.PUT(req(saveBody(s.document)), ctx)).status, 409);
});
test("confirmed legacy source can be saved only with explicit acknowledgement", async () => {
  fixture();
  tables.quotation_versions[0].document = null;
  tables.quotation_versions[0].revision = 0;
  tables.quotation_lines = [
    { id: L, quotation_id: Q, style_no: "C1", qty: 100, offer_usd: 12.5 },
  ];
  tables.quotation_items = [{ id: C, quotation_id: Q, style_no: "OLD" }];
  const s = await server.readQuote(Q, V);
  const r = await route.PUT(
    req({ ...saveBody(s.document), revision: 0, acknowledge_review: true }),
    ctx,
  );
  assert.equal(r.status, 200);
  assert.equal(rpcs[0].args.p_document.requires_review, false);
});
test("currency cannot be relabeled without confirmation", async () => {
  fixture();
  const d = document();
  d.header.currency = "EUR";
  assert.equal((await route.PUT(req(saveBody(d)), ctx)).status, 409);
  assert.equal(rpcs.length, 0);
});
test("signed upload bypasses API file body limit and cannot overwrite existing file", async () => {
  fixture();
  const r = await files.POST(
    req({
      action: "sign",
      version_id: V,
      revision: 4,
      line_id: L,
      file: { name: "cost.xlsx", size: 8 * 1024 * 1024 },
    }),
    ctx,
  );
  assert.equal(r.status, 200);
  assert.equal(r.body.bucket, "quotation-version-files");
  assert.ok(r.body.path.startsWith(Q + "/" + V + "/" + U + "/"));
  assert.equal(storageCalls[0].opts.upsert, false);
});
test("file finalize verifies actual Storage path, size and MIME", async () => {
  fixture();
  const p =
    Q + "/" + V + "/" + U + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.xlsx";
  objects = [
    {
      path: p,
      size: 50,
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  ];
  const r = await files.POST(
    req({
      action: "finalize",
      version_id: V,
      revision: 4,
      line_id: L,
      file: { name: "a.xlsx", path: p, size: 50, type: "fake" },
    }),
    ctx,
  );
  assert.equal(r.status, 200);
  assert.equal(rpcs[0].args.p_file.type, objects[0].type);
});
test("foreign, incomplete and oversized file inputs never finalize", async () => {
  fixture();
  for (const f of [
    { name: "bad.exe", size: 1 },
    { name: "a.xlsx", size: 11 * 1024 * 1024 },
  ])
    assert.equal(
      (
        await files.POST(
          req({
            action: "sign",
            version_id: V,
            revision: 4,
            line_id: L,
            file: f,
          }),
          ctx,
        )
      ).status,
      400,
    );
  assert.equal(
    (
      await files.POST(
        req({
          action: "finalize",
          version_id: V,
          revision: 4,
          line_id: L,
          file: {
            name: "a.xlsx",
            size: 2,
            path:
              Q +
              "/" +
              V +
              "/" +
              B +
              "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.xlsx",
          },
        }),
        ctx,
      )
    ).status,
    400,
  );
  assert.equal(rpcs.length, 0);
});
test("sent/archived files are immutable and stale revisions cannot issue upload tokens", async () => {
  fixture();
  tables.quotation_versions[0].status = "SENT";
  assert.equal(
    (
      await files.POST(
        req({
          action: "sign",
          version_id: V,
          revision: 4,
          line_id: L,
          file: { name: "a.txt", size: 3 },
        }),
        ctx,
      )
    ).status,
    409,
  );
  fixture();
  assert.equal(
    (
      await files.POST(
        req({
          action: "sign",
          version_id: V,
          revision: 3,
          line_id: L,
          file: { name: "a.txt", size: 3 },
        }),
        ctx,
      )
    ).status,
    409,
  );
  assert.equal(storageCalls.length, 0);
});
test("downloads check quote/version/line and use 5-minute private links", async () => {
  fixture();
  tables.quotation_line_attachments = [
    {
      id: C,
      quotation_id: Q,
      version_id: V,
      quotation_line_id: L,
      bucket_name: "quotation-version-files",
      file_path: "q/file.txt",
      file_name: "original.txt",
      is_deleted: false,
    },
  ];
  const r = await files.GET(
    new Request(
      "http://test?version_id=" + V + "&file_id=" + C + "&download=1",
    ),
    ctx,
  );
  assert.equal(r.status, 307);
  assert.equal(storageCalls[0].ttl, 300);
  assert.equal(storageCalls[0].opts.download, "original.txt");
  tables.quotation_line_attachments[0].quotation_line_id = B;
  assert.equal(
    (
      await files.GET(
        new Request("http://test?version_id=" + V + "&file_id=" + C),
        ctx,
      )
    ).status,
    404,
  );
});
test("all missing compatibility routes exist and reject anonymous access", async () => {
  fixture();
  actor = null;
  for (const p of ["lines", "variants", "variant-lines"]) {
    const r = load("src/app/api/quotations/[id]/" + p + "/route.ts");
    assert.equal((await r.GET(new Request("http://test"), ctx)).status, 401);
  }
  assert.equal(queries.length, 0);
});

test("development cost evidence signs a private non-upsert upload and finalizes original file metadata", async () => {
  fixture();
  const file = { name: "Factory RMB.xlsx", size: 23000000 };
  const signed = await evidence.POST(req({ action: "sign", file }), ctx);
  assert.equal(signed.status, 200);
  assert.equal(signed.body.bucket, "quotation-cost-evidence");
  assert.equal(storageCalls[0].opts.upsert, false);
  const payload = {
    action: "finalize", file: { ...file, path: signed.body.path },
    received_date: "2026-12-15", sender: "Development", memo: "Factory cost",
  };
  assert.equal((await evidence.POST(req(payload), ctx)).status, 400);
  objects.push({ path: signed.body.path, size: file.size });
  assert.equal((await evidence.POST(req(payload), ctx)).status, 200);
  assert.equal(rpcs[0].name, "quotation_evidence_write");
  assert.deepEqual(rpcs[0].args.p_file, {
    ...file, path: signed.body.path, received_date: "2026-12-15", sender: "Development", memo: "Factory cost",
  });
});

test("development cost evidence download checks quote ownership and view permission", async () => {
  fixture();
  tables.quotation_cost_evidence = [{ quotation_id: Q, file_no: 1, file_name: "Private original.xlsx", file_path: "p/original.xlsx" }];
  const download = new Request("http://test?download=1");
  assert.equal((await evidence.GET(download, { params: { id: B } })).status, 404);
  assert.equal((await evidence.GET(download, ctx)).status, 307);
  assert.equal(storageCalls[0].opts.download, "Private original.xlsx");
  actor.permissions = [];
  assert.equal((await evidence.GET(download, ctx)).status, 403);
  assert.equal(storageCalls.length, 1);
});

test("commercial outputs omit cost evidence and only the explicit dispatch action records a sent date and method", async () => {
  fixture();
  tables.quotation_versions[0].document.evidence = [1];
  tables.quotation_versions[0].document.lines[0].cost = { source: "direct", currency: "CNY", unit: 11.7, packaging: "excluded" };
  const html = renderToStaticMarkup(await pdf.default({ params: { id: Q }, searchParams: { version_id: V } }));
  assert.doesNotMatch(html, /cost_evidence|Factory RMB|11\.7/);
  assert.equal(rpcs.length, 0);
  assert.equal((await route.POST(req({ action: "sent", version_id: V, revision: 4 }), ctx)).status, 400);
  assert.equal((await route.POST(req({ action: "sent", version_id: V, revision: 4, date: "2026-12-16", method: "WECHAT" }), ctx)).status, 200);
  assert.equal(rpcs[0].name, "quotation_write_current");
  assert.deepEqual(rpcs[0].args.p_file, { date: "2026-12-16", method: "WECHAT" });
});

test("draft outputs are visibly marked without changing the version, and sent outputs lose the draft label", async () => {
  fixture();
  const ExcelJS = require("exceljs");
  for (const status of ["DRAFT", "SENT"]) {
    tables.quotation_versions[0].status = status;
    const input = new Request("http://test?version_id=" + V);
    const response = await excel.GET(input, ctx);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
    const sheet = workbook.getWorksheet("Quotation");
    const html = renderToStaticMarkup(await pdf.default({ params: { id: Q }, searchParams: { version_id: V } }));
    assert.equal(sheet.getCell("A1").value,"JM INTERNATIONAL");
    assert.equal(sheet.getCell("A1").font.size,14);
    assert.equal(sheet.getCell("A2").value,"QUOTATION");
    assert.equal(sheet.getCell("A2").font.size,12);
    const mark=sheet.getCell("I1");
    assert.equal(mark.value,status==="DRAFT"?"DRAFT":null);
    if(status==="DRAFT"){
      assert.equal(mark.font.color.argb,"FFFF0000");
      assert.equal(mark.font.bold,true);
      assert.equal(mark.alignment.horizontal,"right");
    }
    assert.equal(response.headers.get("content-disposition").includes("_DRAFT.xlsx"), status === "DRAFT");
    assert.equal(html.includes("— DRAFT"), status === "DRAFT");
  }
  assert.equal(rpcs.length, 0);
});

test("registered style photos are saved independently of the cost source and follow the selected style", async () => {
  fixture();
  const first = "https://example.invalid/first.png";
  const second = "https://example.invalid/second.png";
  tables.product_development_headers = [
    { style_no: "C1", image_urls: [first], is_deleted: false },
    { style_no: "C2", image_urls: [second], is_deleted: false },
  ];
  const draft = document();
  draft.lines[0].costing_id = null;
  draft.lines[0].cost = { source: "direct", currency: "CNY", unit: 4.53, packaging: "unknown" };
  const saved = await server.prepareQuote(draft);
  assert.equal(saved.lines[0].image_url, first);
  draft.lines[0].style_no = "C2";
  const changed = await server.prepareQuote(draft, saved);
  assert.equal(changed.lines[0].image_url, second);
  assert.equal(changed.lines[0].cost.unit, 4.53);
});

test("a line photo upload appears in PDF and is embedded in Excel", async () => {
  fixture();
  tables.quotation_line_attachments = [{
    id: C, quotation_id: Q, version_id: V, quotation_line_id: L,
    file_name: "product.png", file_path: "q/v/product.png", bucket_name: "quotation-version-files",
    file_size: 68, is_deleted: false,
  }];
  const input = new Request("http://test?version_id=" + V);
  const response = await excel.GET(input, ctx);
  const workbook = new (require("exceljs").Workbook)();
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
  assert.equal(workbook.getWorksheet("Quotation").getImages().length, 1);
  assert.equal(storageCalls.find((s) => s.type === "download").path, "q/v/product.png");
  const html = renderToStaticMarkup(await pdf.default({ params: { id: Q }, searchParams: { version_id: V } }));
  assert.match(html, /files\?version_id=/);
  assert.match(html, /alt="C1"/);
});

test("7 styles x 8 pack options preserve costs internally and do not leak them",async()=>{
  fixture();
  const packs={};
  new Function("exports",ts.transpileModule(fs.readFileSync("src/lib/quotePacks.ts","utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
  }).outputText)(packs);
  const d=document();
  const template={...d.lines[0],remarks:"carry",costing_id:C,image_url:"private",mold_rmb:999,
    tiers:packs.newTiers(packs.braidOptions)};
  template.tiers[4].accessory_cost=0.4;
  template.tiers[4].packaging_cost=0.2;
  template.tiers[4].cost_override=15;
  template.tiers[4].offer_price=25;
  const copy=packs.copyLine(template);
  assert.equal(copy.remarks,"carry");
  assert.equal(copy.tiers[4].accessory_cost,.4);
  assert.equal(copy.tiers[4].offer_price,null);
  assert.equal(copy.tiers[4].cost_override,undefined);
  assert.equal(copy.costing_id,null);
  assert.equal(copy.image_url,undefined);
  assert.equal(copy.mold_rmb,undefined);
  assert.equal(copy.style_no,"");
  assert.throws(()=>packs.pasteLines("A\t0.1\t0.2",template));
  const rows=Array.from({length:7},(_,i)=>["JH"+i,1.1,.5,.64,.78,.92,.59,.73,.87,1.01].join("\t"));
  d.lines=packs.pasteLines(rows.join("\r\n"),template);
  assert.throws(()=>packs.pasteLines(rows.join("\n").replace(".59","bad"),template));
  d.lines[0].mold_rmb=721.55;
  const v=await server.prepareQuote(d);
  assert.equal(new Set(v.lines.flatMap(l=>l.tiers.map(t=>t.id))).size,56);
  assert.equal(v.lines[6].tiers[7].offer_price,1.01);
  assert.equal(v.lines[0].mold_rmb,721.55);
  assert.equal(v.lines[0].tiers[4].accessory_cost,.4);
  const out=rules.commercialQuote(v,"TEST",1,"DRAFT");
  assert.doesNotMatch(JSON.stringify(out),/mold_rmb|721.55|accessory_cost|packaging_cost/);
});

test("buyer exports align shuffled, sparse packs, with dates and public mold fees only", async () => {
  fixture();
  const d=document();
  Object.assign(d.header,{valid_until:"2027-05-01",payment_terms:"Net 30",lead_time:"45 days",contact:"sales@example.test"});
  const {braidOptions}=load("src/lib/quotePacks.ts");
  d.lines=Array.from({length:7},(_,i)=>{
    const tiers=braidOptions.map((opt,k)=>({...opt,id:crypto.randomUUID(),offer_price:(50+k+i)/100,ship_from:"PRIVATE_FACTORY"}));
    if(i===1)tiers.splice(1,1);
    return {...d.lines[0],id:crypto.randomUUID(),style_no:"B"+i,spec:"Zinc",unit:"pkg",mold_rmb:721.55,mold_usd:i===0?55:null,tiers:i?tiers.reverse():tiers};
  });
  tables.quotation_versions[0].document=rules.normalizeQuote(d);
  const response=await excel.GET(new Request("http://test"),ctx);
  const w=new(require("exceljs").Workbook)();
  await w.xlsx.load(Buffer.from(await response.arrayBuffer()));
  const sh=w.worksheets[0];
  assert.equal(sh.pageSetup.orientation,"landscape");
  assert.equal(sh.pageSetup.fitToWidth,1);
  for(const address of ["L3","L4","L5","L6"])
    assert.equal(sh.getCell(address).alignment.horizontal,"left");
  for(const address of ["L4","L5"]){
    assert.ok(sh.getCell(address).value instanceof Date);
    assert.equal(sh.getCell(address).numFmt,"yyyy-mm-dd");
  }
  assert.equal(sh.getCell("F8").value,"Initial only");
  for(const address of ["A1","A2","A3","C3","A7","A10","D11","A17"]){
    assert.notEqual(sh.getCell(address).fill?.pattern,"solid");
    assert.equal(sh.getCell(address).font.color.argb,"FF000000");
  }
  for(const addr of ["A8","F8","I9","N8","J8","M9"]){
    const c=sh.getCell(addr);
    assert.equal(c.fill.fgColor.argb,/^[JM]/.test(addr)?"FFFBE5D6":"FFDDE6F0");
    assert.equal(c.font.bold,true);
    assert.equal(c.font.color.argb,"FF000000");
  }
  for(const addr of ["D10","E11","G12"]){
    const c=sh.getCell(addr);
    assert.equal(c.alignment.horizontal,"center");
    for(const side of ["top","bottom","left","right"])assert.equal(c.border[side].style,"thin");
  }
  assert.ok(sh.model.merges.includes("F8:I8"));
  assert.ok(sh.model.merges.includes("J8:M8"));
  assert.equal(sh.getCell("J8").value,"w/ 4 basic");
  assert.equal(sh.getCell("F9").value,"2PC");
  assert.equal(sh.getCell("N10").value,55);
  assert.equal(sh.getCell("N10").numFmt,"0.00");
  assert.equal(sh.getCell("N11").value,"TBD");
  assert.equal(sh.getCell("J9").value,"2PC");
  assert.equal(sh.getCell("E10").value,"Zinc");
  for(let i=0;i<7;i++)for(let k=0;k<8;k++){
    const c=sh.getCell(i+10,k+6);
    assert.equal(c.value,(i===1&&k===1)?"—":(50+k+i)/100);
    assert.equal(c.numFmt,"0.00");
  }
  const html=renderToStaticMarkup(await pdf.default({params:{id:Q},searchParams:{version_id:V}}));
  assert.match(html,/0\.50</);
  for(const text of [html,JSON.stringify(sh.getSheetValues())]){
    assert.match(text,/Net 30/);
    assert.match(text,/45 days/);
    assert.match(text,/sales@example.test/);
    assert.match(text,/USD 55\.00/);
    assert.doesNotMatch(text,/PRIVATE_FACTORY|721\.55|Total|Amount|Qty|12\.50/);
  }
});

test("one quantity break prints MOQ without base quantity or summary", async()=>{
  fixture();
  tables.quotation_versions[0].document.lines[0].tiers=[{qty:2000,offer_price:2.5}];
  const response=await excel.GET(new Request("http://test"),ctx);
  const w=new(require("exceljs").Workbook)();
  await w.xlsx.load(Buffer.from(await response.arrayBuffer()));
  const sh=w.worksheets[0];
  assert.equal(sh.getCell("F8").value,"MOQ 2,000");
  assert.equal(sh.getCell("F9").value,2.5);
  assert.doesNotMatch(JSON.stringify(sh.getSheetValues()),/Qty|Amount|Total/);
});

test("legacy descriptions, mold notes and custom pack groups agree in both exports",async()=>{
  fixture();
  const d=tables.quotation_versions[0].document;
  const source=d.lines[0];
  delete source.material; // Pre-split revision
  d.lines=["Fine detail, one-piece","Revised back finish","ZINC"].map((spec,i)=>({
    ...source,style_no:["JH06957","JC02217","JC02216"][i],description:"Charm",spec,
    remarks:"Mold required"+(i===1?"\nNew finish":""),
    tiers:["5PCS · Custom set","2PC w/ 4 basic","Custom set (2 PC)"].map((name,k)=>({
      qty:1000,pcs_per_pkg:k?2:5,pack_contents:name,offer_price:[.95,.78,.63][k]
    }))
  }));
  const w=new(require("exceljs").Workbook)();
  await w.xlsx.load(Buffer.from(await (await excel.GET(new Request("http://test"),ctx)).arrayBuffer()));
  const sh=w.worksheets[0];
  assert.ok(sh.model.merges.includes("F8:G8"));
  assert.equal(sh.getCell("F9").value,"2PC");
  assert.equal(sh.getCell("F10").value,.63);
  assert.equal(sh.getCell("G10").value,.95);
  assert.equal(sh.getCell("H10").value,.78);
  assert.equal(sh.getCell("I10").value,"TBD");
  assert.equal(sh.getCell("E10").value,"");
  assert.equal(sh.getCell("E12").value,"ZINC");
  const html=renderToStaticMarkup(await pdf.default({params:{id:Q},searchParams:{version_id:V}}));
  assert.match(html,/colspan="2"[^>]*>Custom set/i);
  const visible=[];
  sh.eachRow(row=>row.eachCell(cell=>{if(cell.master===cell) visible.push(cell.text)}));
  for(const text of [html,visible.join("\n")]){
    assert.match(text,/Charm – Fine detail, one-piece/);
    assert.match(text,/Charm – Revised back finish/);
    assert.ok(text.includes("Mold required for all styles; one-time mold charge (USD) quoted separately."));
    assert.doesNotMatch(text,/All styles: Mold required/);
    assert.equal(text.match(/quoted separately/g).length,1);
    assert.equal(text.match(/Mold required/g).length,1);
    assert.match(text,/JC02217: New finish/);
  }
  const {quoteLayout}=load("src/lib/quoteLayout.ts");
  d.lines[0].remarks="No mold required";
  d.lines[1].remarks="Mold not required";
  d.lines[2].material="Zinc alloy";
  d.lines[2].spec="12 mm";
  const partial=quoteLayout(rules.commercialQuote(d,"Q",1,"DRAFT"));
  assert.ok(partial.remarks.includes("One-time mold charge (USD) quoted separately for JC02216."));
  const section=partial.sections[0];
  assert.deepEqual(section.rows.map(r=>r.cells.at(-1)),["—","—","TBD"]);
  assert.deepEqual(section.rows[2].cells.slice(3,5),["Charm – 12 mm","Zinc alloy"]);
});
