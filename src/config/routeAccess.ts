import { key, pageMenu, type Action } from "./menuAccess";

const routes: Record<string, string> = {
  "after-service": "service",
  "ask-erp": "ask",
  "bank-accounts": "banks",
  companies: "companies",
  costings: "costings",
  credits: "credits",
  "dashboard/overview": "overview",
  "dashboards/overview": "overview",
  "dashboards/orders": "orderDashboard",
  "dashboards/receivables": "receivables",
  "dashboards/ar-aging": "aging",
  "dashboards/performance": "performance",
  "dashboards/samples": "sampleDashboard",
  "dashboards/vendors": "vendors",
  "dashboards/profitability": "profitability",
  "dashboards/expected-profitability": "margin",
  dev: "products",
  styles: "products",
  "finance/cash-accounts": "cashbook",
  "finance/cash-ledger": "cashbook",
  "finance/transfers": "cashbook",
  "finance/expenses": "expenses",
  "finance/lookup": "expenses",
  "fx/rates": "expenses",
  "fx/management": "margin",
  invoices: "invoices",
  "packing-lists": "invoices",
  "offer-groups": "quotes",
  orders: "createPo",
  "po-lines": "margin",
  "production-batches": "batches",
  "production/inhouse-payables": "inhouse",
  "production/subcontract-payables": "subcontract",
  "production/subcontract-advances": "subcontract",
  "production/subcontract-claim-deductions": "subcontract",
  "production/status": "productionStatus",
  "production/purchase-orders": "productionOrders",
  proforma: "proforma",
  quotations: "quotes",
  receipts: "receipts",
  "reports/bank-balance-monthly": "balance",
  "reports/receipts-by-bank": "receipts",
  "sample-requests": "samples",
  samples: "samples",
  shipments: "shipments",
  "work-sheets": "worksheets",
};
export function requirements(
  path: string,
  method: string,
  params: URLSearchParams,
  body?: any,
): string[] {
  path = path.replace(/\/+$/, "") || "/";
  const read = ["HEAD", "GET"].includes(method);
  if (!path.startsWith("/api/")) {
    const id = pageMenu(path);
    if (!id)
      return /^\/[^/]+\/pdf$/.test(path) ? [key("proforma", "export")] : [];
    if (id === "admin") return ["admin"];
    if (/\/(pdf|print)(\/|$)/.test(path) || params.get("autoPdf") === "1")
      return [key(id, "export")];
    return [key(id)];
  }
  const p = path.slice(5).replace(/\/+$/, "");
  if (/^red\/quotation(s|-versions)(\/|$)/.test(p)) return ["admin"];
  if (p.startsWith("admin/")) {
    if (p === "admin/users") return read ? [key("users")] : ["admin"];
    if (p === "admin/roles/permissions" && read) return [key("roles")];
    return ["admin"];
  }
  if (p === "debug-db" || p === "env-check") return ["admin"];
  if (/^shipments\/[^/]+\/(invoice|packing-list)$/.test(p) && read)
    return [key("invoices")];
  if (method === "POST" && /^invoices\/[^/]+\/receipts$/.test(p))
    return [key("receipts", "create")];
  if (read) {
    if (/^orders\/[0-9a-f-]{36}$/i.test(p) && params.get("options") === "shipment")
      return [key("shipments", "create")];
    if (p === "work-sheets/list" && params.get("options") === "subcontract")
      return [key("subcontract")];
    if (
      /^work-sheets\/(list|[0-9a-f-]{36})$/i.test(p) &&
      params.get("options") === "inhouse"
    )
      return [key("inhouse")];
    if (p === "bank-accounts/options") return [key("balance"), key("receipts")];
    if (p === "finance/cash-ledger" && params.get("category") === "EXPENSE")
      return [key("expenseDashboard"), key("cashbook")];
    if (p === "finance/cash-options")
      return [key("subcontract"), key("inhouse")];
    if (p === "production/status/list")
      return [key("productionStatus"), key("productionDashboard")];
    if (p === "dashboards/overview")
      return [key("overview"), key("productionDashboard")];
    if (p === "orders/list") return [key("orders"), key("createPo")];
    if (p === "invoices/unpaid")
      return [key("credits"), key("receipts"), key("invoices")];
    if (/^invoices\/[^/]+\/(receipts|receipt-trace)$/.test(p))
      return [key("receipts")];
    if (
      [
        "work-sheets/vendors",
        "companies/buyers",
        "styles/search",
        "dev/products/search",
      ].includes(p)
    )
      return ["signedIn"];
    if (p === "orders/export")
      return [key("orders", "export"), key("createPo", "export")];
  }
  const prefix = Object.keys(routes).find(
    (r) => p === r || p.startsWith(r + "/"),
  );
  if (!prefix) {
    if (
      read &&
      /^(buyer-brands|buyers(?:\/[\w-]+)?|dashboards\/options\/(buyers|sites))$/.test(
        p,
      )
    )
      return ["signedIn"];
    return ["admin"];
  }
  const id = routes[prefix];
  if (/\/(pdf|excel|xlsx|export)(\/|$)/.test(p)) return [key(id, "export")];
  if (read || p === "ask-erp" || p === "receipts/validate") return [key(id)];
  if (p.startsWith("quotations/") || p.startsWith("sample-requests/"))
    return [key(id)]; // handlers validate workflow actions
  if (p === "companies" && method === "POST")
    return [key("companies", body?.companyId ? "edit" : "create")];
  if (p === "dev/products" && method === "POST")
    return [key("products", body?.createOnly === true ? "create" : "edit")];
  if (/^shipments\/[^/]+\/(invoice|packing-list)$/.test(p))
    return [key("invoices", "create")];
  if (p === "orders")
    return [
      key(
        id,
        method === "DELETE"
          ? "delete"
          : (body?.header ?? body)?.id ||
              (body?.header ?? body)?.header_id ||
              (body?.header ?? body)?.headerId
            ? "edit"
            : "view",
      ),
    ];
  if (p === "bank-accounts/save" || p === "bank-accounts/upsert")
    return [key(id, body?.id ? "edit" : "create")];
  if (p === "production-batches" && method === "POST" && body?.source_id)
    return [key(id, "edit")];
  if (id === "margin" || id === "roles") return [key(id, "edit")];
  if (id === "createPo" && p.endsWith("/duplicate")) return [key(id)];
  if (id === "createPo" && p.endsWith("/upload-image")) return [key(id)];
  if (p === "work-sheets/vendor-prices") return [key(id, "edit")];
  let action: Action =
    method === "DELETE" || /\/(delete|retire|delete-image)$/.test(p)
      ? "delete"
      : method === "PATCH" ||
          method === "PUT" ||
          /\/(confirm|cancel|ship|split|split-line|cancel-lines|revision|import-from-development|valuation|upload-image|rename-folder|reference-images)$/.test(
            p,
          )
        ? "edit"
        : "create";
  if (id === "createPo" && action === "create") action = "view";
  return [key(id, action)];
}
