import { MENU_SECTIONS } from "./menuConfig";

export const actions = ["view", "create", "edit", "delete", "export"] as const;
export type Action = (typeof actions)[number];
export const titles = {
  view: "조회",
  create: "등록",
  edit: "수정",
  delete: "삭제",
  export: "엑셀·PDF",
};

// Stable IDs are independent of translated labels. Legacy keys are read only
// as defaults, never modified when changing a menu.
const specs: Record<string, [string, string, string?]> = {
  "/home": ["home", ""],
  "/ask-erp": ["ask", ""],
  "/users": ["users", ""],
  "/companies": ["companies", "ced"],
  "/roles": ["roles", ""],
  "/dev/product-register": ["products", "cedx", "dev.product"],
  "/costings": ["costings", "ced", "dev.costings"],
  "/quotations": ["quotes", "cedx", "dev.costings"],
  "/sample-requests": ["samples", "ced", "dev.sample_requests"],
  "/dev/bom-library": ["bom", "ced", "dev.bom"],
  "/po/create": ["createPo", "edx", "po"],
  "/po/list": ["orders", "x"],
  "/proforma": ["proforma", "cedx", "proforma"],
  "/shipments": ["shipments", "ced", "shipment"],
  "/invoices": ["invoices", "cedx", "invoice"],
  "/after-service": ["service", "ced"],
  "/work-sheets": ["worksheets", "cedx", "work_sheet"],
  "/production/subcontract-payables": ["subcontract", "cedx"],
  "/production/inhouse-payables": ["inhouse", "ced"],
  "/production/purchase-orders": ["productionOrders", "cedx", "purchase_order"],
  "/production/status": ["productionStatus", "x", "production_status"],
  "/production/batches": ["batches", "ced"],
  "/dashboards/overview": ["overview", "x"],
  "/dashboards/orders": ["orderDashboard", "x"],
  "/dashboards/performance": ["performance", "x"],
  "/dashboards/receivables": ["receivables", "x"],
  "/dashboards/samples": ["sampleDashboard", "x"],
  "/dashboards/production": ["productionDashboard", "x"],
  "/dashboards/vendors": ["vendors", "x"],
  "/dashboards/profitability": ["profitability", "x"],
  "/dashboards/expected-profitability": ["margin", "ex"],
  "/finance/expense-dashboard": ["expenseDashboard", "x"],
  "/dashboards/ar-aging": ["aging", "x"],
  "/finance/cashbook": ["cashbook", "cedx"],
  "/bank-accounts": ["banks", "ced"],
  "/receipts": ["receipts", "cedx", "receipts"],
  "/finance/expenses": ["expenses", "ced"],
  "/credits": ["credits", "c"],
  "/reports/bank-balance-monthly": ["balance", ""],
  "/admin/users": ["admin", ""],
};
const letters = { view: "", create: "c", edit: "e", delete: "d", export: "x" };
export function key(id: string, action: Action = "view") {
  return "menu." + id + "." + action;
}
export const isAdminMenu = (id: string) => ["users", "roles", "admin"].includes(id);
export const groups = MENU_SECTIONS.map((section) => ({
  label: section.label,
  items: section.items.map((item) => {
    const [id, flags, legacy] = specs[item.href];
    const inherited = [item.perm].flat().filter(Boolean) as string[];
    return {
      ...item,
      id,
      inherited,
      fields: actions
        .filter((a) => flags.includes(letters[a]))
        .map((action) => ({
          action,
          code: key(id, action),
          from:
            action !== "view" &&
            legacy &&
            (action !== "export" || legacy === "production_status")
              ? [legacy + "." + action]
              : inherited,
        })),
    };
  }),
}));
export const menus = groups.flatMap((g) => g.items);
// Keep all keys for Admin and stripping stale grants, but never delegate admin menus.
export const menuKeys = new Set(menus.flatMap((m) => m.fields.map((f) => f.code)));
export const fields = menus.filter((m) => !isAdminMenu(m.id)).flatMap((m) => m.fields);
export const assignableKeys = new Set(fields.map((f) => f.code));
export const sidebarSections = groups.map((g) => ({
  ...g,
  items: g.items.map((i) => ({ ...i, perm: key(i.id) })),
}));
export type Rule = { perm_key: string; allowed: boolean };
export function menuDefaults(legacy: Set<string>) {
  return fields
    .filter(
      (f) => f.from.some((p) => legacy.has(p)),
    )
    .map((f) => f.code);
}
export function resolveMenus(
  defaults: Set<string>,
  overrides: Map<string, boolean>,
) {
  const effective = new Set<string>();
  for (const menu of menus) {
    if (isAdminMenu(menu.id)) continue;
    if (!(overrides.get(key(menu.id)) ?? defaults.has(key(menu.id)))) continue;
    for (const f of menu.fields)
      if (overrides.get(f.code) ?? defaults.has(f.code)) effective.add(f.code);
  }
  return effective;
}
export function pageMenu(path: string) {
  if (/^\/po\/[^/]+\/samples(?:\/|$)/.test(path)) return "samples";
  const alias: Record<string, string> = {
    "/finance/ar": "receipts",
    "/finance/cash-ledger": "cashbook",
    "/finance/transfers": "cashbook",
    "/reports/receipts-by-bank": "receipts",
    "/samples": "samples",
    "/production-status": "productionStatus",
    "/settings/fx-management": "margin",
    "/packing-lists": "invoices",
    "/offer-groups": "quotes",
    "/red/quotations": "admin",
    "/red/quotation-versions": "admin",
  };
  for (const [prefix, id] of Object.entries(alias))
    if (path === prefix || path.startsWith(prefix + "/")) return id;
  return menus.find((m) => path === m.href || path.startsWith(m.href + "/"))
    ?.id;
}
