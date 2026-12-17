const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

test("both New buttons navigate without creating headers", () => {
  for (const file of ["page.tsx", "list/page.tsx"]) {
    const source = fs.readFileSync("src/app/costings/" + file, "utf8");
    const body = source.match(/function createNew\(\) \{([\s\S]*?)\n  \}/)[1];
    assert.equal(body.trim(), 'router.push("/costings/draft");');
  }
});

// Run the editor handlers with in-memory hooks and a recording Supabase client.
function draft(id = "draft") {
  const calls = [], state = [], routes = [];
  let index, confirm = true;
  const hooks = {
    useState(initial) {
      const key = index++;
      if (!(key in state)) state[key] = initial;
      return [state[key], v => { state[key] = typeof v === "function" ? v(state[key]) : v; }];
    },
    useRef: value => hooks.useState({ current: value })[0],
    useMemo: fn => fn(),
    useEffect() {},
    useTransition: () => [false, fn => fn()],
  };
  const db = {
    from(table) {
      if (table === "companies") return { select() { return this; }, eq() { return this; }, order: () => ({ data: [] }) };
      if (id !== "draft") return {
        select() { return this; }, eq() { return this; }, data: [],
        maybeSingle: () => ({ data: { id, style_no: "ABC" } }),
        order: () => ({ data: [] }),
      };
      return { insert: row => { calls.push([table, row]); return {}; } };
    },
    storage: { from: () => ({
      upload: path => { calls.push(["upload", path]); return {}; },
      getPublicUrl: path => ({ data: { publicUrl: "https://example.invalid/" + path } }),
    }) },
  };
  const source = fs.readFileSync("src/app/costings/[id]/page.tsx", "utf8")
    .replace("function CostingEditor(", "export function CostingEditor(");
  const code = ts.transpileModule(source, { fileName: "page.tsx", compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const exports = {};
  const router = { push: url => routes.push(url), back: () => routes.push("back"), replace: url => routes.push(url) };
  const load = name => name === "react" ? hooks : name === "next/navigation" ? { useRouter: () => router }
    : name.endsWith("supabaseClient") ? { createSupabaseBrowserClient: () => db }
    : name === "react/jsx-runtime" ? require(name) : new Proxy({}, {get: () => "div"});
  const document = { createElement: name => name === "img" ? { set src(_) { this.onload(); } }
    : { getContext: () => ({drawImage(){}}), toBlob: fn => fn(new Blob(["image"])) } };
  new Function("exports", "require", "window", "document", code)(exports, load, {confirm: () => confirm}, document);
  function render() {
    index = 0;
    const tree = exports.CostingEditor({ id, resetDraft: () => { state.length = 0; } });
    const nodes = [];
    function visit(el) {
      if (Array.isArray(el)) return el.forEach(visit);
      if (el?.props) { nodes.push(el.props); visit(el.props.children); }
    }
    visit(tree);
    return nodes;
  }
  return { calls, routes, render, confirm: v => { confirm = v; }, hooks };
}

async function mount(id) {
  const d = draft(id);
  const effects = [];
  d.hooks.useEffect = fn => effects.push(fn);
  d.render();
  d.hooks.useEffect = () => {};
  for (const run of effects) run();
  const tick = () => new Promise(resolve => setImmediate(resolve));
  await tick();
  const click = label => d.render().find(p => p.children === label && p.onClick).onClick();
  const style = () => d.render().find(p => p.placeholder === "e.g. JK260001");
  return { ...d, tick, click, style };
}

test("Save keeps the entered style and opens its own saved record", async () => {
  const d = await mount();
  d.style().onChange({target: {value: "ABC"}});
  await d.click("Save");
  assert.equal(d.style().value, "ABC");
  const header = d.calls[0][1];
  assert.equal(header.style_no, "ABC");
  assert.deepEqual(d.routes, ["/costings/" + header.id]);
});

test("Clear on a saved costing opens a separate draft without writing anything", async () => {
  const d = await mount("saved-id");
  assert.equal(d.style().value, "ABC");
  d.confirm(false);
  d.click("Clear");
  assert.deepEqual(d.routes, ["/costings/draft"]);
  assert.deepEqual(d.calls, []);
});

test("Clear can be cancelled after edits and resets a draft without saving it", async () => {
  for (const id of ["draft", "saved-id"]) {
    const d = await mount(id);
    d.style().onChange({target: {value: "XYZ"}});
    d.confirm(false);
    d.click("Clear");
    assert.equal(d.style().value, "XYZ");
    assert.deepEqual(d.routes, []);
    d.confirm(true);
    d.click("Clear");
    if (id === "draft") assert.equal(d.style().value, "");
    else assert.deepEqual(d.routes, ["/costings/draft"]);
    assert.deepEqual(d.calls, []);
  }
});

test("Back and cancelled Save leave no records; confirmed Save writes one header and photos", async () => {
  const d = await mount();
  const { click, tick } = d;
  d.render().find(p => p.type === "file").onChange({target:{files:[new Blob(["photo"])]}});
  await tick();
  d.confirm(false);
  await click("Save");
  click("Back");
  assert.deepEqual(d.routes, ["back"]);
  assert.deepEqual(d.calls, []);
  d.confirm(true);
  const save = d.render().find(p => p.children === "Save").onClick;
  await Promise.all([save(), save()]);
  assert.deepEqual(d.calls.map(([table]) => table), ["costing_headers", "upload", "costing_images"]);
  const header = d.calls[0][1];
  assert.match(header.style_no, /^TMP-\d{14}$/);
  assert.equal(d.calls[2][1][0].costing_id, header.id);
  assert.equal(d.routes.at(-1), "/costings/" + header.id);
});
