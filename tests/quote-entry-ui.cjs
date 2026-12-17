// Optional component interaction test: use the bundled test-only renderer path.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  ts = require("typescript");
const rendererPath =
  process.env.QUOTATION_TEST_RENDERER_MODULE || "react-test-renderer";
const Renderer = require(rendererPath),
  React = require(
    path.join(
      path.dirname(require.resolve(rendererPath + "/package.json")),
      "../react",
    ),
  ),
  { act } = Renderer;

function load(file) {
  const code = ts.transpileModule(fs.readFileSync("src/" + file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  const imports = {
    react: React,
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/input": { Input: "input" },
    "next/navigation": { useRouter: () => ({}) },
    "@/components/auth/MenuExport": ({ children }) => children,
    "./QuotePhaseOne": {
      quoteRequest: async () => ({}),
      PriceIndicator: () => null,
      CostEvidence: () => null,
    },
    "@/lib/quotationPhotos": { quotationLinePhoto: () => null },
    "@/components/ui/dialog": new Proxy(
      {},
      { get: (_, key) => (key === "Dialog" ? () => null : "div") },
    ),
    "./QuotationPurgeDialog": () => null,
    "@/lib/supabaseClient": {},
  };
  new Function("require", "exports", "React", code)(
    (name) =>
      imports[name] ||
      load(
        name === "./menuConfig"
          ? "config/menuConfig.ts"
          : name === "./PackTools"
            ? "components/quotation/PackTools.tsx"
            : name.slice(2) + ".ts",
      ),
    exports,
    React,
  );
  return exports;
}
let redirect = "";
global.window = Object.assign(new EventTarget(), {
  location: {
    pathname: "/quotations/Q",
    search: "?tab=price",
    hash: "",
    replace: (url) => (redirect = url),
  },
  confirm: () => true,
  setTimeout,
});
global.confirm = () => true;
global.alert = (m) => {
  if (!m.includes("저장했습니다")) throw Error(m);
};
const cache = new Map();
global.sessionStorage = global.localStorage = {
  getItem: (k) => cache.get(k),
  setItem: (k, v) => cache.set(k, v),
  removeItem: (k) => cache.delete(k),
};
const response = (data) => ({ ok: true, json: async () => data });
let app;
const button = (s) =>
  app.root
    .findAllByType("button")
    .find((b) => b.children.join("").startsWith(s));
const field = (s) => app.root.findByProps({ "aria-label": s });
const change = (el, value) =>
  act(() => {
    el.props.onChange({ target: { value } });
  });
test("copy menu preview freezes allowed and denied without changing role", async () => {
  const users = ["B", "A"].map((user_id) => ({
    user_id,
    email: user_id + "@test",
    role: user_id === "B" ? "staff" : "manager",
    is_active: true,
  }));
  let sent;
  global.fetch = async (url, opts) => {
    if (opts.method === "PATCH") {
      sent = JSON.parse(opts.body);
      return response({ success: true });
    }
    return response({
      users,
      user: users[1],
      base_permissions: ["menu.banks.view"],
      overrides: [],
      effective_permissions: ["menu.receipts.view"],
    });
  };
  await act(async () => {
    app = Renderer.create(
      React.createElement(load("app/admin/users/page.tsx").default),
    );
  });
  change(field("권한을 가져올 사용자"), "A");
  await act(async () => {
    await button("권한 복사 미리보기").props.onClick();
  });
  assert.equal(sent, undefined);
  await act(async () => {
    await button("Save (").props.onClick();
  });
  assert.equal(sent.user_id, "B");
  assert.equal(sent.changes["menu.receipts.view"], "allow");
  assert.equal(sent.changes["menu.banks.view"], "deny");
  for (const id of ["users", "roles", "admin"])
    assert.equal(sent.changes["menu." + id + ".view"], undefined);
  assert.equal(sent.role, undefined);
  act(() => app.unmount());
});
test("preset, paste, matrix price, save, draft recovery", async () => {
  let expire = false;
  let saved,
    loads = 0;
  const item = {
    id: crypto.randomUUID(),
    style_no: "",
    qty: 1,
    unit: "pc",
    internal: {},
    tiers: [],
    description: "",
    remarks: "",
  };
  const state = {
    canEdit: true,
    version: { id: "v", status: "DRAFT" },
    revision: 1,
    quotation: {},
    versions: [],
    sources: [],
    files: [],
    document: { header: { currency: "USD" }, lines: [item] },
  };
  global.fetch = async (url, opts) => {
    if (url.endsWith("bootstrap")) return response({ userId: "U" });
    if (opts.method === "PUT") {
      if (expire)
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: "Auth session missing!" }),
        };
      saved = JSON.parse(opts.body);
      return response({ ...saved, revision: 2 });
    }
    loads++;
    return response(state);
  };
  const editor = load("components/quotation/GeneralQuoteEditor.tsx").default;
  const mount = async () =>
    act(async () => {
      app = Renderer.create(React.createElement(editor, { id: "Q" }));
    });
  await mount();
  change(field("팩 프리셋"), "Braid Charm · 2–5PC × 2종 · 1K");
  act(() => button("불러오기").props.onClick());
  change(app.root.findByProps({ placeholder: "새 프리셋 이름" }), "my preset");
  act(() => button("현재 옵션 저장").props.onClick());
  assert.ok(cache.get("jm-packs:U").includes("my preset"));
  const preset = JSON.parse(cache.get("jm-packs:U"))[0];
  assert.equal(preset.unit, "pkg");
  assert.deepEqual(
    preset.options.map((t) => t.packaging_cost),
    Array(8).fill(0.97),
  );
  assert.deepEqual(
    preset.options.map((t) => t.accessory_cost),
    [0, 0, 0, 0, 0.4, 0.4, 0.4, 0.4],
  );
  act(() => button("불러오기").props.onClick());
  change(
    field("엑셀 표"),
    [
      "Style",
      "원가",
      "Material",
      "Description",
      "금형비(RMB)",
      ...Array(8).fill("Price"),
    ].join("\t") +
      "\n" +
      [
        "JH06957",
        0.63,
        "ZINC",
        "Charm",
        "150",
        0.5,
        0.64,
        0.78,
        0.92,
        0.59,
        0.73,
        0.87,
        1.01,
      ].join("\t"),
  );
  act(() => button("표 적용").props.onClick());
  const price = "JH06957 2PC initial only  1000 오퍼";
  change(field(price), "2.31");
  change(app.root.findAllByProps({ "aria-label": "팩 포장비" })[0], "0");
  change(field("팩 프리셋"), "Braid Charm · 2–5PC × 2종 · 1K");
  act(() => button("불러오기").props.onClick());
  assert.equal(field(price).props.value, 2.31);
  assert.equal(
    app.root.findAllByProps({ "aria-label": "팩 포장비" })[0].props.value,
    0.97,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  act(() => app.unmount());
  await mount();
  assert.equal(field(price).props.value, 2.31);
  change(field(price), "0.50");
  expire = true;
  await act(async () => {
    button("견적 전체 저장").props.onClick();
  });
  assert.equal(
    new URL(redirect, "https://erp.example").searchParams.get("redirectTo"),
    "/quotations/Q?tab=price",
  );
  act(() => app.unmount());
  expire = false;
  window.confirm = () => false;
  await mount();
  assert.equal(field(price).props.value, 0.5);
  await act(async () => {
    button("견적 전체 저장").props.onClick();
  });
  const line = saved.document.lines[0];
  assert.equal(line.tiers[0].offer_price, 0.5);
  assert.deepEqual(
    [
      line.description,
      line.material,
      line.mold_rmb,
      line.unit,
      line.cost.packaging,
    ],
    ["Charm", "ZINC", 150, "pkg", "excluded"],
  );
  const { packCost } = load("lib/quotePricing.ts");
  assert.equal(packCost(line.cost, line.tiers[0]), 2.23);
  assert.equal(packCost(line.cost, line.tiers[4]), 2.63);
  assert.equal(loads, 3);
  assert.equal(
    [...cache.keys()].some((k) => k.startsWith("jm-quote:")),
    false,
  );
  act(() => app.unmount());
});

test("optional columns support no headers, header subsets, blanks and legacy rows", () => {
  const { pasteLines, braidOptions, newTiers } = load("lib/quotePacks.ts");
  const l = { unit: "pkg", tiers: newTiers(braidOptions) };
  const row = (fields) => fields.concat(Array(8).fill(".50")).join("\t");
  assert.equal(pasteLines(row(["A", 0.63]), l)[0].unit, "pkg");
  assert.equal(
    pasteLines(row(["A", 0.63, "steel"]), l, ["spec"])[0].spec,
    "steel",
  );
  assert.equal(
    pasteLines(row(["A", 0.63, "Charm", "steel", ""]), l)[0].mold_rmb,
    null,
  );
  const table =
    row(["Style No.", "Cost (CNY)", "Mold RMB"]) + "\n" + row(["B", 0.63, 0]);
  assert.equal(pasteLines(table, l)[0].mold_rmb, 0);
  assert.throws(() => pasteLines(row(["A", 0.63, "bad"]), l, ["mold_rmb"]));
  const both=pasteLines(row(["Style","Cost","Spec","Material"])+"\n"+row(["A",.63,"12 mm","Zinc"]),l)[0];
  assert.equal(both.material,"Zinc");
  assert.equal(both.spec,"12 mm");
  assert.throws(()=>pasteLines(row(["Style","Cost","Material","재질"])+"\n"+row(["A",.63,"a","b"]),l));
});
