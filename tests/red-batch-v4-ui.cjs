const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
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
const cache = {};
function load(file) {
  if (cache[file]) return cache[file].exports;
  const m = { exports: {} };
  cache[file] = m;
  const filename = path.resolve(__dirname, "..", file),
    js = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText;
  vm.runInThisContext("(function(require,module,exports){" + js + "\n})", {
    filename,
  })(
    (s) =>
      s === "react"
        ? React
        : s === "@/components/ui/button"
          ? { Button: (props) => React.createElement("button", props) }
          : s === "@/components/ui/input"
            ? { Input: (props) => React.createElement("input", props) }
            : s === "@/lib/redBatchCode"
              ? load("src/lib/redBatchCode.ts")
              : s === "@/components/production/RedBatchPoPicker"
                ? load("src/components/production/RedBatchPoPicker.tsx")
                : s === "@/lib/redBatchVendors"
                  ? load("src/lib/redBatchVendors.ts")
                  : require(s),
    m,
    m.exports,
  );
  return m.exports;
}
const Component = load("src/app/production/batches/page.tsx").default;
const Q = "11111111-1111-4111-8111-111111111111",
  row = {
    id: Q,
    buyer_code: "RED",
    sku_code: "ASSORT-1",
    vendor_initial: "J",
    mfg_date: "2026-11-19",
    run_no: 1,
    label_type: "M",
    version: 0,
    batch_code: "JZ47DM0",
    po_no: "PO-1",
    guideline_version: "4.0",
    created_at: "2026-11-19",
  };
const button = (r, label) =>
  r.root.findAllByType("button").find((b) => b.children.join("") === label);
const input = (r, id) => r.root.findByProps({ id });
const change = async (r, id, value) =>
  act(async () => input(r, id).props.onChange({ target: { value } }));
const event = { preventDefault() {} };
const response = (data) => ({
  ok: true,
  json: async () => ({ success: true, ...data }),
});
global.window = { scrollTo() {}, confirm: () => true };
function network(rows = [], setupRequired = false) {
  const posts = [];
  global.fetch = async (url, init) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(init.body));
      return response({ row: { ...row, ...posts.at(-1), id: Q } });
    }
    return response({ rows, setupRequired });
  };
  return posts;
}
async function mount() {
  let r;
  await act(async () => {
    r = Renderer.create(React.createElement(Component));
  });
  return r;
}

const box = (r, label) => r.root.findByProps({ "aria-label": label });
const toggle = async (r, label) =>
  act(async () => box(r, label).props.onChange());
test("no batch without PO and selected SKU", async () => {
  const posts = network();
  const r = await mount();
  await change(r, "start-date", "2027-01-01");
  await change(r, "manufacturing-origin", "CN");
  await change(r, "label-type", "M");
  await change(r, "run", "2");
  assert.ok(JSON.stringify(r.toJSON()).includes("QZ53NM0"));
  await act(async () => r.root.findAllByType("form")[0].props.onSubmit(event));
  assert.equal(posts.length, 0);
  r.unmount();
});
test("revision action locks production identity and saves a source-linked label revision", async () => {
  const posts = network([row]);
  const r = await mount();
  await act(async () => button(r, "라벨 수정").props.onClick());
  assert.ok(input(r, "sku").props.disabled);
  assert.ok(input(r, "start-date").props.disabled);
  assert.ok(input(r, "run").props.disabled);
  assert.ok(JSON.stringify(r.toJSON()).includes("JZ47DM1"));
  await act(async () => r.root.findAllByType("form")[0].props.onSubmit(event));
  assert.equal(posts[0].source_id, Q);
  assert.equal(posts[0].version, 1);
  assert.equal(posts[0].run_no, 1);
  await act(async () => r.unmount());
});
test("missing schema disables saving while old batch history stays visible", async () => {
  network([{ ...row, guideline_version: "legacy", sku_code: undefined }], true);
  const r = await mount();

  await change(r, "label-type", "M");
  assert.ok(button(r, "선택한 0개 SKU 생산 배치 저장").props.disabled);
  assert.equal(button(r, "라벨 수정"), undefined);
  assert.ok(JSON.stringify(r.toJSON()).includes(row.batch_code));
  r.unmount();
});
test("label version nine prevents further revisions", async () => {
  network([{ ...row, version: 9, batch_code: "JZ47DM9" }]);
  const r = await mount();
  assert.ok(button(r, "라벨 수정").props.disabled);
  r.unmount();
});
const PO = "22222222-2222-4222-8222-222222222222",
  LINE = "55555555-5555-4555-8555-555555555555";
const findSelect = (r, suffix) =>
  r.root
    .findAllByType("select")
    .find((node) => String(node.props.id).endsWith(suffix));
const waitPicker = async () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
test("exact PO search, select all, clear all, individual toggles and single bulk submission", async () => {
  const posts = [];
  global.fetch = async (url, init) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(init.body));
      return response({ row: { ...row, id: Q, sku_code: posts[0].sku_code } });
    }
    if (url.includes("/options?")) {
      const params = new URL(url, "http://test").searchParams;
      return params.has("po_id")
        ? response({
            po: { id: PO, po_no: "4500162462" },
            rows: [
              {
                id: LINE,
                sku_code: "649674165419",
                buyer_style_no: "HZ110",
                upc: "649674165419",
                color: "Assort",
              },
              { id: Q, sku_code: "HZ118", buyer_style_no: "HZ118" },
            ],
          })
        : response({
            rows: [
              {
                id: PO,
                po_no: "4500162462",
                manufacturing_origin: "CN",
                status: "CONFIRMED",
              },
            ],
            hasMore: false,
          });
    }
    return response({ rows: [] });
  };
  const r = await mount();
  await act(async () =>
    r.root
      .findAllByType("input")
      .find((x) => x.props.id?.endsWith("-search"))
      .props.onChange({ target: { value: "4500162462" } }),
  );
  await waitPicker();
  await toggle(r, "전체 선택");
  assert.ok(box(r, "HZ118 선택").props.checked);
  await toggle(r, "전체 선택");
  assert.equal(box(r, "HZ110 선택").props.checked, false);
  await toggle(r, "HZ118 선택");
  assert.equal(box(r, "전체 선택").props.checked, false);
  await toggle(r, "HZ110 선택");
  assert.ok(box(r, "전체 선택").props.checked);
  assert.equal(input(r, "po").props.value, "4500162462");
  assert.equal(input(r, "vendor").props.value, "Q");
  assert.ok(input(r, "vendor").props.readOnly);
  assert.ok(input(r, "manufacturing-origin").props.disabled);
  await change(r, "start-date", "2026-11-19");
  await change(r, "label-type", "M");
  await act(async () => r.root.findAllByType("form")[0].props.onSubmit(event));
  assert.equal(posts[0].po_id, PO);
  assert.equal(posts.length, 1);
  assert.deepEqual(
    posts[0].items.map((i) => i.id),
    [Q, LINE],
  );
  assert.equal(posts[0].version, 0);
  await act(async () => r.unmount());
});
test("changing PO clears the previous SKU and ignores an older in-flight item response", async () => {
  const SECOND = "66666666-6666-4666-8666-666666666666";
  let resolveOld;
  global.fetch = async (url) => {
    if (!url.includes("/options?")) return response({ rows: [] });
    const selected = new URL(url, "http://test").searchParams.get("po_id");
    if (selected === PO)
      return new Promise(
        (resolve) =>
          (resolveOld = () =>
            resolve(
              response({
                rows: [{ id: LINE, sku_code: "OLD", buyer_style_no: "OLD" }],
              }),
            )),
      );
    if (selected === SECOND)
      return response({
        rows: [{ id: SECOND, sku_code: "NEW", buyer_style_no: "NEW" }],
      });
    return response({
      rows: [
        { id: PO, po_no: "PO-1" },
        { id: SECOND, po_no: "PO-2" },
      ],
      hasMore: false,
    });
  };
  const r = await mount();
  await waitPicker();
  await act(async () =>
    findSelect(r, "-po").props.onChange({ target: { value: PO } }),
  );
  await act(async () =>
    findSelect(r, "-po").props.onChange({ target: { value: SECOND } }),
  );
  await act(async () => resolveOld());
  assert.ok(!JSON.stringify(r.toJSON()).includes("OLD"));
  await toggle(r, "NEW 선택");
  assert.equal(input(r, "po").props.value, "PO-2");
  await act(async () => r.unmount());
});
test("manual manufacturing selection changes the first letter from China Q to Vietnam J", async () => {
  network();
  const r = await mount();
  await change(r, "start-date", "2026-11-19");
  await change(r, "label-type", "M");
  await change(r, "manufacturing-origin", "CN");
  assert.equal(input(r, "vendor").props.value, "Q");
  assert.ok(JSON.stringify(r.toJSON()).includes("QZ47DM0"));
  await change(r, "manufacturing-origin", "VN");
  assert.equal(input(r, "vendor").props.value, "J");
  assert.ok(JSON.stringify(r.toJSON()).includes("JZ47DM0"));
  await act(async () => r.unmount());
});
test("Vietnam PO automatically selects JM Vietnam and vendor J", async () => {
  global.fetch = async (url) => {
    if (!url.includes("/options?")) return response({ rows: [] });
    if (new URL(url, "http://test").searchParams.has("po_id"))
      return response({
        rows: [{ id: LINE, sku_code: "VN-STYLE", buyer_style_no: "VN-STYLE" }],
      });
    return response({
      rows: [
        {
          id: PO,
          po_no: "VN-PO-1",
          manufacturing_origin: "VN",
          status: "CONFIRMED",
        },
      ],
      hasMore: false,
    });
  };
  const r = await mount();
  await waitPicker();
  await act(async () =>
    findSelect(r, "-po").props.onChange({ target: { value: PO } }),
  );
  assert.equal(input(r, "manufacturing-origin").props.value, "VN");
  assert.ok(input(r, "manufacturing-origin").props.disabled);
  assert.equal(input(r, "vendor").props.value, "J");
  await act(async () => r.unmount());
});
test("PO filters default to all, reload with unbatched scope and clear the selected item", async () => {
  const requests = [];
  global.fetch = async (url) => {
    if (!url.includes("/options?")) return response({ rows: [] });
    const params = new URL(url, "http://test").searchParams;
    requests.push(params);
    return params.has("po_id")
      ? response({
          rows: [
            { id: LINE, sku_code: "649674165419", buyer_style_no: "HZ110" },
          ],
        })
      : response({
          rows: [
            {
              id: PO,
              po_no: "RED-PO",
              manufacturing_origin: "CN",
              pending_qty: 10,
              unbatched_pending_line_count: 1,
            },
          ],
          hasMore: false,
        });
  };
  const r = await mount();
  await waitPicker();
  assert.equal(requests[0].get("scope"), "all");
  await act(async () =>
    findSelect(r, "-po").props.onChange({ target: { value: PO } }),
  );
  await toggle(r, "HZ110 선택");
  await act(async () =>
    findSelect(r, "-scope").props.onChange({ target: { value: "unbatched" } }),
  );
  assert.ok(!JSON.stringify(r.toJSON()).includes("HZ110"));
  assert.equal(input(r, "po").props.value, "");
  await waitPicker();
  assert.equal(requests.at(-1).get("scope"), "unbatched");
  await act(async () => r.unmount());
});
