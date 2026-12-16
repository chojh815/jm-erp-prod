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
global.window = {
  addEventListener() {},
  removeEventListener() {},
  confirm: () => true,
  setTimeout,
};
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
test("preset, paste, matrix price, save, draft recovery", async () => {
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
  change(field("엑셀 표"), ["ABC", 1, 2, 3, 4, 5, 6, 7, 8, 9].join("\t"));
  act(() => button("표 적용").props.onClick());
  const price = "ABC 2PC initial only  1000 오퍼";
  change(field(price), "2.31");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  act(() => app.unmount());
  await mount();
  assert.equal(field(price).props.value, 2.31);
  await act(async () => {
    button("견적 전체 저장").props.onClick();
  });
  assert.equal(saved.document.lines[0].tiers[0].offer_price, 2.31);
  assert.equal(loads, 2);
  assert.equal(
    [...cache.keys()].some((k) => k.startsWith("jm-quote:")),
    false,
  );
  act(() => app.unmount());
});
