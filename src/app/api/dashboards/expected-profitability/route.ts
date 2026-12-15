// src/app/api/dashboards/expected-profitability/route.ts
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { plannedFxLabel, plannedFxRate, type PlannedFx } from "@/lib/plannedFx";

function num(v: string | null, fallback?: number) {
  if (v == null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function styleKey(v: unknown) {
  return String(v ?? "").trim().toUpperCase();
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const q = (sp.get("q") ?? "").trim();
    const buyerId = (sp.get("buyer_id") ?? "").trim();
    const brand = (sp.get("brand") ?? "").trim();
    const start = (sp.get("start") ?? "").trim();
    const end = (sp.get("end") ?? "").trim();
    const marginMin = num(sp.get("margin_min"));
    const marginMax = num(sp.get("margin_max"));
    const missingOnly = (sp.get("missing_only") ?? "false") === "true";
    let query = supabaseAdmin
      .from("v_expected_profitability")
      .select("*")
      .order("order_date", { ascending: false, nullsFirst: false })
      .order("po_no", { ascending: true })
      .order("line_no", { ascending: true });

    if (buyerId) query = query.eq("buyer_id", buyerId);
    if (brand) query = query.ilike("buyer_brand_name", `%${brand}%`);
    if (start) query = query.gte("order_date", start);
    if (end) query = query.lte("order_date", end);
    if (q) {
      query = query.or(
        [
          `po_no.ilike.%${q}%`,
          `jm_style_no.ilike.%${q}%`,
          `buyer_style_no.ilike.%${q}%`,
          `buyer_name.ilike.%${q}%`,
          `description.ilike.%${q}%`,
        ].join(",")
      );
    }

    const [{ data, error }, buyersRes] = await Promise.all([
      query,
      supabaseAdmin
        .from("po_headers")
        .select("buyer_id,buyer_name")
        .eq("is_deleted", false)
        .not("buyer_id", "is", null)
        .order("buyer_name", { ascending: true }),
    ]);

    if (error) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (buyersRes.error) {
      return NextResponse.json(
        { success: false, error: buyersRes.error.message },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const sourceRows = Array.isArray(data) ? data : [];
    type OrderFx = { id: string; order_date: string | null; planned_fx: PlannedFx | null };
    const poByLine = new Map<string, OrderFx>();
    const lineIds = sourceRows.map(row => String(row.po_line_id)).filter(Boolean);
    for (let start = 0; start < lineIds.length; start += 200) {
      const { data: links, error: linksError } = await supabaseAdmin
        .from("po_lines").select("id,po_headers!inner(id,order_date,planned_fx)")
        .in("id", lineIds.slice(start, start + 200));
      if (linksError) throw linksError;
      for (const link of links ?? []) {
        const header = Array.isArray(link.po_headers) ? link.po_headers[0] : link.po_headers;
        if (header) poByLine.set(link.id, header);
      }
    }

    const months = new Map<string, Promise<PlannedFx>>();
    function previewFx(orderDate: string | null): Promise<PlannedFx> {
      const month = orderDate ? orderDate.slice(0, 7) + "-01" : "";
      const previous = months.get(month);
      if (previous) return previous;
      const loading = (async () => {
        const { data: fx, error: fxError } = await supabaseAdmin
          .rpc("resolve_planned_po_fx", { p_order_date: month || null });
        if (fxError) throw fxError;
        return fx as PlannedFx;
      })();
      months.set(month, loading);
      return loading;
    }

    const productStyles = Array.from(
      new Set(
        sourceRows
          .map((row: any) => styleKey(row.jm_style_no))
          .filter(Boolean)
      )
    );

    const developmentCostByStyle = new Map<
      string,
      { localCost: number; currency: string }
    >();
    if (productStyles.length > 0) {
      const { data: productRows, error: productError } = await supabaseAdmin
        .from("product_development_headers")
        .select("id,style_no,currency")
        .eq("is_deleted", false)
        .in("style_no", productStyles);

      if (productError) {
        return NextResponse.json(
          { success: false, error: productError.message },
          { status: 500, headers: { "Cache-Control": "no-store" } }
        );
      }

      const productIds = (productRows ?? []).map((row: any) => row.id);
      if (productIds.length > 0) {
        const [materialsResult, operationsResult] = await Promise.all([
          supabaseAdmin
            .from("product_development_materials")
            .select("product_id,qty,unit_cost")
            .in("product_id", productIds)
            .eq("is_deleted", false),
          supabaseAdmin
            .from("product_development_operations")
            .select("product_id,qty,unit_cost")
            .in("product_id", productIds)
            .eq("is_deleted", false),
        ]);

        const childError = materialsResult.error ?? operationsResult.error;
        if (childError) {
          return NextResponse.json(
            { success: false, error: childError.message },
            { status: 500, headers: { "Cache-Control": "no-store" } }
          );
        }

        const localCostByProduct = new Map<string, number>();
        for (const line of [...(materialsResult.data ?? []), ...(operationsResult.data ?? [])]) {
          const productId = String((line as any).product_id ?? "");
          const amount = Number((line as any).qty ?? 0) * Number((line as any).unit_cost ?? 0);
          if (!productId || !Number.isFinite(amount)) continue;
          localCostByProduct.set(productId, (localCostByProduct.get(productId) ?? 0) + amount);
        }

        for (const product of productRows ?? []) {
          const key = styleKey((product as any).style_no);
          const currency = styleKey((product as any).currency) || "CNY";
          const localCost = localCostByProduct.get(String((product as any).id));
          if (!key || localCost === undefined) continue;
          developmentCostByStyle.set(key, { localCost, currency });
        }
      }
    }

    const enrichedRows = await Promise.all(sourceRows.map(async (row: any) => {
      const po = poByLine.get(String(row.po_line_id));
      const basis = po?.planned_fx ?? await previewFx(po?.order_date ?? row.order_date ?? null);
      const common = { ...row, po_header_id: po?.id, po_fx_locked: !!po?.planned_fx };
      const developmentCost = developmentCostByStyle.get(styleKey(row.jm_style_no));
      if (!developmentCost) {
        return { ...common, has_planned_cost: row.planned_unit_cost != null };
      }

      const rate = plannedFxRate(basis, developmentCost.currency);
      const planned = rate ? Math.round((developmentCost.localCost / rate) * 1e6) / 1e6 : null;
      const qty = Number(row.qty ?? 0);
      const revenue = Number(row.revenue_usd ?? 0);
      const optionalUnitCost = Number(row.optional_unit_cost ?? 0);
      const totalUnitCost = planned === null ? null : planned + optionalUnitCost;
      const expectedCogs = totalUnitCost === null ? null : qty * totalUnitCost;
      const expectedMargin = expectedCogs === null ? null : revenue - expectedCogs;

      return {
        ...common,
        planned_unit_cost: planned,
        total_unit_cost: totalUnitCost,
        expected_cogs: expectedCogs,
        expected_margin: expectedMargin,
        margin_pct: revenue > 0 && expectedMargin !== null ? expectedMargin / revenue : null,
        has_planned_cost: planned !== null,
        source_cost_currency: `${developmentCost.currency} (PRODUCT DEVELOPMENT)`,
        source_fx_rate_to_usd: rate ? 1 / rate : null,
        source_fx_label: plannedFxLabel(basis, developmentCost.currency),
        source_cny_per_usd: developmentCost.currency === "CNY" ? rate : null,
      };
    }));

    const rows = enrichedRows.filter((row: any) => {
      if (missingOnly && row.has_planned_cost) return false;
      const margin = row.margin_pct == null ? null : Number(row.margin_pct);
      if (marginMin != null && (margin === null || margin < marginMin / 100)) return false;
      if (marginMax != null && (margin === null || margin > marginMax / 100)) return false;
      return true;
    });

    // IMPORTANT: keep summary field names aligned with existing page.tsx
    const summary = rows.reduce(
      (acc: any, r: any) => {
        acc.revenue_usd += Number(r.revenue_usd ?? 0);
        acc.expected_cogs += Number(r.expected_cogs ?? 0);
        acc.expected_margin += Number(r.expected_margin ?? 0);
        acc.missing_count += r.has_planned_cost ? 0 : 1;
        return acc;
      },
      { revenue_usd: 0, expected_cogs: 0, expected_margin: 0, missing_count: 0 }
    );

    summary.margin_pct =
      summary.revenue_usd > 0 && summary.missing_count === 0 ? summary.expected_margin / summary.revenue_usd : null;
    summary.row_count = rows.length;

    const buyerMap = new Map<string, { id: string; name: string }>();
    for (const row of buyersRes.data ?? []) {
      const id = String((row as any).buyer_id ?? "").trim();
      const name = String((row as any).buyer_name ?? "").trim();
      if (!id || !name) continue;
      if (!buyerMap.has(id)) buyerMap.set(id, { id, name });
    }
    const buyers = Array.from(buyerMap.values()).sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json(
      { success: true, rows, summary, buyers },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message ?? "Failed to load expected profitability" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
