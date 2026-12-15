import { isCompletedDashboardShipment } from "@/lib/dashboardShipping";
import { calculatePoLineAmounts } from "@/lib/poAmounts";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type StyleColumn = "buyer_style_no" | "jm_style_no";

export type StyleOrder = {
  id: string;
  poNo: string;
  buyer: string | null;
  orderDate: string | null;
  status: string | null;
  buyerStyle: string | null;
  jmStyle: string | null;
  qty: number;
  shippedQty: number;
  cancelledQty: number;
  pendingQty: number;
  uom: string | null;
  unitPrice: number | null;
  amount: number;
  currency: string | null;
};

async function findStyleLines(column: StyleColumn, style: string) {
  const pageSize = 500;
  const pattern = style.replace(/[\\%_]/g, "\\$&");
  const found = [];
  let cursor: string | undefined;

  while (true) {
    let query = supabaseAdmin.from("po_lines").select(
      "id,buyer_style_no,jm_style_no,qty,qty_cancelled,uom,unit_price,unit_price_precise,amount,currency,po_headers!inner(po_no,buyer_name,order_date,status,currency,is_deleted)"
    ).or("is_deleted.is.null,is_deleted.eq.false");
    query = style.includes("*") ? query.eq(column, style) : query.ilike(column, pattern);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query.order("id").limit(pageSize);
    if (error) throw error;
    const page = data ?? [];
    found.push(...page);
    if (page.length < pageSize) return found;
    cursor = page[page.length - 1].id;
  }
}

async function shippedByPoLine(poLineIds: string[]) {
  const shipped = new Map<string, number>();
  const batchSize = 100;
  const pageSize = 500;

  for (let i = 0; i < poLineIds.length; i += batchSize) {
    const batch = poLineIds.slice(i, i + batchSize);
    let cursor: string | undefined;
    while (true) {
      let query = supabaseAdmin.from("shipment_lines")
        .select("id,po_line_id,shipped_qty,shipments!inner(status,is_deleted)")
        .in("po_line_id", batch)
        .or("is_deleted.is.null,is_deleted.eq.false");
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await query.order("id").limit(pageSize);
      if (error) throw error;
      const rows = data ?? [];
      for (const row of rows) {
        const shipment = Array.isArray(row.shipments) ? row.shipments[0] : row.shipments;
        if (!shipment || !isCompletedDashboardShipment(shipment)) continue;
        const qty = Number(row.shipped_qty);
        if (qty > 0 && Number.isFinite(qty)) {
          shipped.set(row.po_line_id, (shipped.get(row.po_line_id) ?? 0) + qty);
        }
      }
      if (rows.length < pageSize) break;
      cursor = rows[rows.length - 1].id;
    }
  }
  return shipped;
}

export async function lookupStyleHistory(style: string): Promise<StyleOrder[]> {
  const [buyerMatches, jmMatches] = await Promise.all([
    findStyleLines("buyer_style_no", style),
    findStyleLines("jm_style_no", style),
  ]);
  const matchingLines = new Map([...buyerMatches, ...jmMatches].map(line => [line.id, line]));
  const shipped = await shippedByPoLine([...matchingLines.keys()]);
  const orders: StyleOrder[] = [];

  for (const line of matchingLines.values()) {
    const po = Array.isArray(line.po_headers) ? line.po_headers[0] : line.po_headers;
    if (!po?.po_no || po.is_deleted || po.status?.toUpperCase() === "DELETED") continue;
    const shippedQty = shipped.get(line.id) ?? 0;
    const cancelled = ["CANCELLED", "CANCELED"].includes(String(po.status ?? "").trim().toUpperCase());
    const { amounts, totals } = calculatePoLineAmounts(line, shippedQty, shippedQty, cancelled);
    const unitPrice = line.unit_price_precise ?? line.unit_price;
    orders.push({
      id: line.id,
      poNo: po.po_no,
      buyer: po.buyer_name,
      orderDate: po.order_date,
      status: po.status,
      buyerStyle: line.buyer_style_no,
      jmStyle: line.jm_style_no,
      qty: totals.orderQty,
      shippedQty: totals.shippedQty,
      cancelledQty: totals.cancelledQty,
      pendingQty: totals.pendingQty,
      uom: line.uom,
      unitPrice: unitPrice == null ? null : Number(unitPrice),
      amount: amounts.order,
      currency: line.currency || po.currency || null,
    });
  }

  return orders.sort((a, b) =>
    (b.orderDate ?? "").localeCompare(a.orderDate ?? "") ||
    a.poNo.localeCompare(b.poNo, undefined, { numeric: true }) ||
    a.id.localeCompare(b.id)
  );
}
