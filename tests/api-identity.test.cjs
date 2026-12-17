const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const ts = require("typescript");
let user, profile, rows;
function load(name) {
  const module = { exports: {} };
  const code = ts.transpileModule(
    fs.readFileSync(path.resolve(__dirname, "..", name), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText;
  const request = (name) => {
    if (name === "next/headers")
      return { cookies: () => ({ getAll: () => [], set() {} }) };
    if (name === "@supabase/ssr")
      return {
        createServerClient: () => ({
          auth: { getUser: async () => ({ data: { user }, error: null }) },
        }),
      };
    if (name === "@/lib/supabaseAdmin")
      return {
        supabaseAdmin: {
          from(table) {
            let id;
            const q = {
              select() {
                return q;
              },
              eq(field, value) {
                if (field === "user_id") id = value;
                return q;
              },
              async upsert(values, options) {
                assert.equal(table, "user_permission_overrides");
                assert.equal(options.onConflict, "user_id,perm_key");
                for (const v of values) {
                  const at = rows[table].findIndex(
                    (r) => r.user_id === v.user_id && r.perm_key === v.perm_key,
                  );
                  if (at < 0) rows[table].push(v);
                  else rows[table][at] = v;
                }
                return { error: null };
              },
              delete() {
                return q;
              },
              async in(field, keys) {
                rows[table] = rows[table].filter(
                  (r) => r.user_id !== id || !keys.includes(r[field]),
                );
                return { error: null };
              },
              maybeSingle() {
                return q;
              },
              then(resolve) {
                return Promise.resolve({
                  data:
                    table === "user_profiles"
                      ? id === "recipient"
                        ? rows.target
                        : profile
                      : rows[table] || [],
                  error: null,
                }).then(resolve);
              },
            };
            return q;
          },
        },
      };
    if (name === "@/config/permissions")
      return load("src/config/permissions.ts");
    if (name === "@/config/routeAccess")
      return load("src/config/routeAccess.ts");
    if (name === "@/config/menuAccess") return load("src/config/menuAccess.ts");
    if (name === "@/lib/effectiveAccess" || name === "./effectiveAccess")
      return load("src/lib/effectiveAccess.ts");
    if (name === "../config/menuAccess" || name === "./menuAccess")
      return load("src/config/menuAccess.ts");
    if (name === "./menuConfig") return load("src/config/menuConfig.ts");
    return require(name);
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(
    request,
    module,
    module.exports,
  );
  return module.exports;
}
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "test-anon";
const { menus, groups, menuKeys, menuDefaults, resolveMenus, key, pageMenu } =
  load("src/config/menuAccess.ts");
const { requirements } = load("src/config/routeAccess.ts");
const { getApiIdentity } = load("src/lib/apiIdentity.ts");
const { PERMISSIONS, ROLE_DEFAULT_PERMISSIONS } = load(
  "src/config/permissions.ts",
);
function fixture(role = "staff") {
  user = { id: "user-id", email: "auth@example.com" };
  profile = {
    user_id: user.id,
    email: "profile@example.com",
    name: "Staff A",
    role,
    is_active: true,
  };
  rows = {};
}
test("identity rejects anonymous, missing and inactive profiles", async () => {
  fixture();
  user = null;
  await assert.rejects(getApiIdentity(), { status: 401 });
  fixture();
  profile = null;
  await assert.rejects(getApiIdentity(), { status: 404 });
  fixture();
  profile.is_active = false;
  await assert.rejects(getApiIdentity(), { status: 403 });
});
test("admin retains all existing permissions and normalized role", async () => {
  fixture(" ADMIN ");
  const identity = await getApiIdentity();
  assert.equal(identity.role, "admin");
  assert.deepEqual(identity.permissions, [...PERMISSIONS, ...menuKeys]);
  assert.equal(identity.user.email, "profile@example.com");
});
test("DB role permissions, overrides and legacy revokes retain their precedence", async () => {
  fixture();
  rows.v_role_permission_codes = [
    { permission_code: "view" },
    { permission_code: "edit" },
  ];
  rows.role_permission_defaults = [{ perm_key: "edit", allowed: false }];
  rows.user_permission_overrides = [
    { perm_key: "edit", allowed: true },
    { perm_key: "view", allowed: false },
  ];
  rows.user_permission_grants = [{ perm_key: "download" }];
  rows.user_permission_revokes = [{ perm_key: "edit" }];
  assert.deepEqual((await getApiIdentity()).permissions, ["download"]);
});
test("missing permission rows retain constants fallback; unknown roles become viewer", async () => {
  fixture();
  assert.deepEqual((await getApiIdentity()).permissions, [
    ...ROLE_DEFAULT_PERMISSIONS.staff,
    ...menuDefaults(new Set(ROLE_DEFAULT_PERMISSIONS.staff)),
  ]);
  fixture("unknown");
  const identity = await getApiIdentity();
  assert.equal(identity.role, "viewer");
  assert.deepEqual(identity.permissions, [
    ...ROLE_DEFAULT_PERMISSIONS.viewer,
    ...menuDefaults(new Set(ROLE_DEFAULT_PERMISSIONS.viewer)),
  ]);
});

test("every visible menu is independently assignable with the original OR defaults", () => {
  assert.equal(new Set(menus.map((m) => m.id)).size, menus.length);
  for (const m of menus) {
    assert.equal(pageMenu(m.href), m.id);
    const d = new Set(menuDefaults(new Set(PERMISSIONS)));
    const enabled = resolveMenus(d, new Map());
    const reduced = resolveMenus(d, new Map([[key(m.id), false]]));
    for (const other of menus)
      assert.equal(
        reduced.has(key(other.id)),
        m !== other && enabled.has(key(other.id)),
      );
    for (const f of m.fields) assert.ok(!reduced.has(f.code));
  }
});
test("Finance, dashboards, quotes and ask preserve defaults until specifically changed", async () => {
  fixture("viewer");
  rows.v_role_permission_codes = [
    { permission_code: "receipts.view" },
    { permission_code: "dev.costings.view" },
  ];
  rows.user_permission_overrides = [
    { perm_key: "menu.banks.view", allowed: false },
    { perm_key: "menu.ask.view", allowed: true },
    { perm_key: "menu.quotes.view", allowed: false },
  ];
  const p = (await getApiIdentity()).permissions;
  for (const k of [
    "receipts",
    "cashbook",
    "credits",
    "balance",
    "expenses",
    "ask",
    "costings",
    "aging",
  ])
    assert.ok(p.includes(key(k)), k);
  for (const k of ["banks", "quotes", "orders", "profitability"])
    assert.ok(!p.includes(key(k)), k);
});
test("a full copy keeps both allows and denies despite different target defaults", () => {
  const a = resolveMenus(
    new Set(menuDefaults(new Set(["dashboard.finance", "receipts.view"]))),
    new Map([[key("banks"), false]]),
  );
  const b = resolveMenus(
    new Set(menuDefaults(new Set(PERMISSIONS))),
    new Map([...menuKeys].map((k) => [k, a.has(k)])),
  );
  assert.deepEqual(a, b);
});
test("finance paths require the corresponding operation including edit-by-id", () => {
  const check = (path, method, expected, body) =>
    assert.deepEqual(requirements(path, method, new URLSearchParams(), body), [
      expected,
    ]);
  check("/api/bank-accounts/upsert", "POST", "menu.banks.edit", { id: "x" });
  check("/api/bank-accounts/save", "POST", "menu.banks.create", {});
  check("/api/receipts/123", "DELETE", "menu.receipts.delete");
  check("/api/finance/cash-ledger", "GET", "menu.cashbook.view");
  check("/api/finance/expenses/123/confirm", "POST", "menu.expenses.edit");
  check("/api/reports/bank-balance-monthly", "GET", "menu.balance.view");
  check("/api/credits", "POST", "menu.credits.create");
  check("/api/admin/users/permission-overrides", "PATCH", "admin");
});

const { middleware } = load("src/middleware.ts");
function visit(pathname, method = "GET", body) {
  const { NextRequest } = require("next/server");
  return middleware(
    new NextRequest("https://erp.example" + pathname, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
}
test("Admin pages and APIs reject non-admin roles even with old grants", async () => {
  const admin = groups.find(g => g.label === "Admin").items;
  assert.deepEqual(admin.map(m => m.href), ["/users", "/roles", "/admin/users"]);
  assert.deepEqual(groups.find(g => g.label === "Basic").items.map(m => m.href), ["/companies"]);
  const paths = [...admin.map(m => m.href), "/api/admin/users", "/api/admin/roles/permissions", "/api/admin/users/list"];
  for (const role of ["manager", "staff", "viewer", "owner", "admin"]) {
    fixture(role);
    rows.v_role_permission_codes = ["users.manage", "roles.manage"].map(permission_code => ({permission_code}));
    rows.user_permission_overrides = admin.map(m => ({perm_key:key(m.id), allowed:true}));
    const {permissions} = await getApiIdentity();
    for (const m of admin) assert.equal(permissions.includes(key(m.id)), role === "admin");
    for (const path of paths)
      assert.equal((await visit(path)).status, role === "admin" ? 200 : 403, role + path);
  }
});

test("each Finance grant admits its page and own API but no other Finance menu", async () => {
  const finance = groups.find((g) => g.label === "Finance").items;
  const resources = {
    cashbook: "finance/cash-ledger",
    banks: "bank-accounts/list",
    receipts: "receipts",
    expenses: "finance/expenses",
    credits: "credits",
    balance: "reports/bank-balance-monthly",
  };
  assert.equal(finance.length, 6);
  for (const allowed of finance) {
    fixture("viewer");
    rows.v_role_permission_codes = [{ permission_code: "home.view" }];
    rows.user_permission_overrides = [
      { perm_key: key(allowed.id), allowed: true },
    ];
    for (const m of finance) {
      const status = allowed.id === m.id ? 200 : 403;
      assert.equal((await visit(m.href)).status, status, m.href);
      if (m.id !== "credits")
        assert.equal(
          (await visit("/api/" + resources[m.id])).status,
          status,
          m.id,
        );
    }
    assert.equal((await visit("/api/credits", "POST")).status, 403);
    assert.equal(
      (await visit("/api/invoices/123/receipts", "POST")).status,
      403,
    );
    assert.equal((await visit("/receipts/123/pdf")).status, 403);
    assert.equal((await visit("/admin/users")).status, 403);
  }
});
test("personal menu decisions override role settings, and view gates actions", async () => {
  fixture("manager");
  rows.role_permission_defaults = [
    { perm_key: key("receipts"), allowed: false },
    { perm_key: key("receipts", "create"), allowed: true },
    { perm_key: key("receipts", "export"), allowed: true },
  ];
  const create = () => visit("/api/invoices/id/receipts", "POST");
  assert.equal((await create()).status, 403);
  rows.user_permission_overrides = [
    { perm_key: key("receipts"), allowed: true },
  ];
  assert.equal((await create()).status, 200);
  assert.equal((await visit("/receipts/id/pdf")).status, 200);
  rows.user_permission_overrides.push({
    perm_key: key("receipts", "create"),
    allowed: false,
  });
  assert.equal((await create()).status, 403);
  assert.equal((await visit("/api/invoices/id/receipts")).status, 200);
});
test("login landing respects assigned menus and administrator status", async () => {
  fixture("staff");
  rows.v_role_permission_codes = [{ permission_code: key("home") }];
  rows.user_permission_overrides = [
    { perm_key: key("home"), allowed: false },
    { perm_key: key("banks"), allowed: true },
  ];
  const response = await visit("/home");
  assert.equal(
    response.headers.get("location"),
    "https://erp.example/bank-accounts",
  );
  assert.equal(
    (await visit("/api/admin/users/permission-overrides", "PATCH")).status,
    403,
  );
  assert.equal((await visit("/po/123/samples")).status, 403);
  assert.equal((await visit("/123/pdf")).status, 403);
  fixture("admin");
  assert.equal((await visit("/admin/users")).status, 200);
  profile.is_active = false;
  assert.equal((await visit("/admin/users")).status, 403);
  user = null;
  assert.equal((await visit("/api/receipts")).status, 401);
});

test("admin saves and resets a recipient without touching legacy permissions or the source", async () => {
  fixture("admin");
  const { PATCH } = load(
    "src/app/api/admin/users/permission-overrides/route.ts",
  );
  rows.target = { role: "manager", is_active: true };
  const saved = (rows.user_permission_overrides = [
    { user_id: "recipient", perm_key: "receipts.view", allowed: true },
    { user_id: "user-id", perm_key: key("banks"), allowed: false },
  ]);
  const original = saved.slice();
  const patch = (changes) =>
    PATCH(
      new Request("https://erp.example/api/admin/users/permission-overrides", {
        method: "PATCH",
        body: JSON.stringify({ user_id: "recipient", changes }),
      }),
    );
  for (const id of ["users", "roles", "admin"])
    assert.equal((await patch({ [key(id)]: "allow" })).status, 400);
  assert.equal(
    (await patch({ [key("banks")]: "deny", [key("receipts")]: "allow" }))
      .status,
    200,
  );
  assert.equal(saved.length, 4);
  assert.equal(
    (await patch({ [key("banks")]: "default", [key("receipts")]: "default" }))
      .status,
    200,
  );
  assert.deepEqual(rows.user_permission_overrides, original);
  rows.target.role = "admin";
  assert.equal((await patch({ [key("banks")]: "allow" })).status, 403);
  profile.role = "staff";
  rows.target.role = "staff";
  assert.equal((await patch({ [key("banks")]: "allow" })).status, 403);
});
test("shipment create permits only the reduced PO projection", async () => {
  fixture("staff");
  rows.v_role_permission_codes = [
    { permission_code: "shipment.view" },
    { permission_code: "shipment.create" },
  ];
  const path = "/api/orders/11111111-1111-4111-8111-111111111111";
  assert.equal((await visit(path + "?options=shipment")).status, 200);
  assert.equal((await visit(path)).status, 403);
  rows.user_permission_overrides = [
    { perm_key: key("shipments", "create"), allowed: false },
  ];
  assert.equal((await visit(path + "?options=shipment")).status, 403);
});
