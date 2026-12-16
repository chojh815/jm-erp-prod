import { getApiIdentity } from "@/lib/apiIdentity";
import { supabaseAdmin as db } from "@/lib/supabaseAdmin";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import {
  QuoteError,
  normalizeQuote,
  defaultQuoteExpiry,
  normalizeQuotePolicy,
  UUID,
  type QuoteDocument,
  type QuoteLine,
} from "@/lib/generalQuoteRules";
import { adjustCosting, costingTotal, type CostingItem, type QuoteCost } from "@/lib/quotePricing";
export { db, QuoteError };
export async function quoteActor(
  action: "view" | "edit" | "create" | "delete" = "view",
) {
  const actor = await getApiIdentity();
  const a={...actor,permissions:actor.permissions.filter(p=>!p.startsWith("dev.costings.")).concat(
    actor.permissions.filter(p=>p.startsWith("menu.quotes.")).map(p=>p.replace("menu.quotes.","dev.costings."))
  )};
  if (
    !a.permissions.includes("dev.costings.view") ||
    (action !== "view" && !a.permissions.includes("dev.costings." + action))
  )
    throw new QuoteError("Quotation 권한이 없습니다.", 403);
  return a;
}
export function quoteJson(data: any) {
  return NextResponse.json(
    { ok: true, success: true, ...data },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export function quoteFailure(e: any) {
  const m = String(e?.message || "처리하지 못했습니다.");
  const setup = /schema cache|does not exist|Could not find.*function/i.test(m);
  return NextResponse.json(
    {
      ok: false,
      success: false,
      error: setup ? "일반 Quotation DB 업데이트가 필요합니다." : m,
    },
    {
      status: setup ? 503 : e?.status || 500,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
export function checkDb(r: any) {
  if (r.error)
    throw new QuoteError(
      r.error.message,
      ["40001", "55000"].includes(r.error.code)
        ? 409
        : r.error.code === "P0002"
          ? 404
          : 500,
    );
  return r.data;
}
export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const value = (x: any) => (x == null || x === "" ? null : Number(x));
export async function legacyRows(table: string, column: string, id: string) {
  const r = await db.from(table).select("*").eq(column, id);
  if (r.error) {
    if (["42P01", "PGRST205", "42703"].includes(r.error.code)) return [];
    throw r.error;
  }
  return (r.data || []).filter((x) => !x.is_deleted);
}
export function legacyLine(
  r: any,
  base: any = {},
  tiers: any[] = [],
): QuoteLine {
  return {
    id: r.id,
    style_no:
      r.style_no ||
      r.buyer_style_no ||
      r.our_style_no ||
      r.internal_style_no ||
      base.style_no ||
      "(Style 확인 필요)",
    description: r.description || base.description || "",
    qty: Number(r.qty || r.quantity || base.qty || 1),
    unit: r.unit || "pc",
    offer_price: value(
      r.offer_usd ?? r.offer_price_usd ?? r.price_usd ?? r.offer_price,
    ),
    target_price: value(r.target_price),
    remarks: r.remarks || r.notes || "",
    costing_id: r.costing_id || base.costing_id || null,
    internal: { legacy_snapshot: r },
    tiers: tiers.map((t) => ({
      id: t.id,
      qty: Number(t.moq || t.qty || 1),
      offer_price: value(t.price_usd ?? t.unit_price ?? t.offer_price),
      ship_from: t.origin_code || t.ship_from || "",
      remarks: t.notes || "",
    })),
  };
}
export async function readQuote(
  id: string,
  versionId?: string,
  source?: string,
) {
  if (!UUID.test(id) || (versionId && !UUID.test(versionId)))
    throw new QuoteError("유효하지 않은 견적 ID입니다.");
  const q = checkDb(
    await db.from("quotation_headers").select("*").eq("id", id).maybeSingle(),
  );
  if (!q) throw new QuoteError("견적이 없습니다.", 404);
  const versions =
    checkDb(
      await db
        .from("quotation_versions")
        .select("*")
        .eq("quotation_id", id)
        .order("version_no", { ascending: false }),
    ) || [];
  const v = versionId
    ? versions.find((x: any) => x.id === versionId)
    : versions[0];
  if (!v)
    throw new QuoteError("견적 버전이 없습니다. DB 설정을 확인해 주세요.", 404);
  let document: QuoteDocument = v.document,
    sources: { key: string; label: string; document: QuoteDocument }[] = [];
  if (!document) {
    const [base, items, variants, variantLines] = await Promise.all([
      legacyRows("quotation_lines", "quotation_id", id),
      legacyRows("quotation_items", "quotation_id", id),
      legacyRows("quotation_variants", "quotation_id", id),
      legacyRows(
        "quotation_variant_lines",
        "quotation_variant_id",
        "00000000-0000-0000-0000-000000000000",
      ),
    ]);
    // Variant lines use a variant FK, not quotation_id, in the live schema.
    const groupRows: any[] = [...variantLines];
    if (variants.length) {
      const r = await db
        .from("quotation_variant_lines")
        .select("*")
        .in(
          "quotation_variant_id",
          variants.map((v) => v.id),
        );
      if (r.error) throw r.error;
      groupRows.push(...(r.data || []).filter((x) => !x.is_deleted));
      const alt = await db
        .from("quotation_variant_lines")
        .select("*")
        .in(
          "variant_id",
          variants.map((v) => v.id),
        );
      if (alt.error) throw alt.error;
      for (const x of alt.data || [])
        if (!x.is_deleted && !groupRows.some((r) => r.id === x.id))
          groupRows.push(x);
    }
    const h = v.header_snapshot || q;
    const header = {
      buyer_id: h.buyer_id || null,
      buyer_code: h.buyer_code || "",
      buyer_name: h.buyer_name || "",
      brand: h.buyer_brand_name || h.brand || "",
      subject: h.subject || "",
      quotation_date: String(
        h.quotation_date ||
          h.received_date ||
          h.received_at ||
          h.created_at ||
          today(),
      ).slice(0, 10),
      received_at: String(h.received_at || h.received_date || "").slice(0, 10),
      valid_until: h.valid_until || "",
      currency: h.currency || "USD",
      incoterm: h.incoterm || "FOB",
      remarks: h.remarks || h.notes || "",
    };
    const add = (
      key: string,
      label: string,
      lines: QuoteLine[],
      currency = header.currency,
    ) => {
      if (!lines.length) return;
      sources.push({
        key,
        label,
        document: {
          header: { ...header, currency },
          lines,
          requires_review: false,
          source_note: label,
        },
      });
    };
    add(
      "lines",
      "기존 기본 견적 행",
      base.map((l) =>
        legacyLine(
          l,
          {},
          variants.filter((t) => t.quotation_line_id === l.id && t.moq),
        ),
      ),
      "USD",
    );
    add(
      "items",
      "기존 Items 행",
      items.map((l) => legacyLine(l)),
    );
    for (const group of variants.filter((x) =>
      groupRows.some((r) => (r.quotation_variant_id || r.variant_id) === x.id),
    )) {
      add(
        "variant:" + group.id,
        "기존 옵션: " + (group.label || group.variant_no || group.id),
        groupRows
          .filter((r) => (r.quotation_variant_id || r.variant_id) === group.id)
          .map((r) =>
            legacyLine(
              r,
              base.find((l) => l.id === r.quotation_line_id),
            ),
          ),
        group.currency || header.currency,
      );
    }
    if (!sources.length)
      sources.push({
        key: "empty",
        label: "기존 행 없음 · 원본 확인 후 입력 필요",
        document: {
          header,
          lines: [],
          requires_review: true,
          source_note: "기존 행 없음 · 원본 확인 후 입력 필요",
        },
      });
    const chosen = source ? sources.find((s) => s.key === source) : sources[0];
    if (!chosen) throw new QuoteError("유효하지 않은 기존 가격 출처입니다.");
    document = structuredClone(chosen.document);
    document.requires_review =
      document.lines.length === 0 ||
      sources.length > 1 ||
      document.lines.some(
        (l) =>
          l.offer_price == null ||
          l.style_no === "(Style 확인 필요)" ||
          l.internal.legacy_snapshot?.qty === 0,
      ) ||
      document.header.currency !== header.currency;
  }
  const lineIds = new Set(document.lines.map((l) => l.id));
  const files =
    checkDb(
      await db
        .from("quotation_line_attachments")
        .select("*")
        .eq("quotation_id", id)
        .eq("version_id", v.id)
        .eq("is_deleted", false)
        .order("created_at")
        .order("id"),
    ) || [];
  return {
    quotation: q,
    versions: versions.map(({ document, header_snapshot, ...row }: any) => row),
    version: { ...v, document: undefined, header_snapshot: undefined },
    document,
    revision: Number(v.revision),
    legacy: !v.document,
    sources,
    files: files.filter((f: any) => lineIds.has(f.quotation_line_id)),
  };
}
export async function writeQuote(
  action: string,
  actor: any,
  id: string | null,
  versionId: string | null,
  revision: number | null,
  document: QuoteDocument | null,
  note = "",
  file: any = null,
) {
  if ((id && !UUID.test(id)) || (versionId && !UUID.test(versionId)))
    throw new QuoteError("견적과 버전 ID를 확인해 주세요.");
  if (document && ["create", "save"].includes(action) && !document.header.valid_until)
    document.header.valid_until = defaultQuoteExpiry(document.header.quotation_date);
  const r = await db.rpc(["sent", "revise"].includes(action) ? "quotation_write_current" : "quotation_write", {
    p_action: action,
    p_quote: id,
    p_version: versionId,
    p_revision: revision,
    p_document: document,
    p_actor: actor.user.id,
    p_note: note.slice(0, 2000),
    p_file: file,
  });
  return checkDb(r);
}
export async function copyCosting(id: string): Promise<QuoteLine> {
  if (!UUID.test(id)) throw new QuoteError("Costing ID를 확인해 주세요.");
  const c = checkDb(
    await db
      .from("costing_headers")
      .select("*")
      .eq("id", id)
      .eq("is_deleted", false)
      .maybeSingle(),
  );
  if (!c) throw new QuoteError("Costing이 없습니다.", 404);
  const [materials, operations, images] = await Promise.all([
    db.from("costing_material_lines").select("*").eq("costing_id", id),
    db.from("costing_operation_lines").select("*").eq("costing_id", id),
    db.from("costing_images").select("image_url,is_primary,sort_order").eq("costing_id", id),
  ]);
  const photo = developmentPhoto((checkDb(images) || []).slice().sort((a: any, b: any) =>
    Number(!!b.is_primary) - Number(!!a.is_primary) || a.sort_order - b.sort_order
  ).map((r: any) => r.image_url));
  function rows(result: typeof materials, kind: CostingItem["kind"]): CostingItem[] {
    return (checkDb(result) || []).filter((r: any) => !r.is_deleted)
      .sort((a: any, b: any) => (a.row_index ?? a.line_no ?? 0) - (b.row_index ?? b.line_no ?? 0)
        || String(a.id).localeCompare(String(b.id)))
      .map((r: any) => ({
        id: kind + ":" + r.id, kind, name: String(r.material_name || r.operation_name || ""),
        spec: r.spec || "", supplier: r.supplier_name || r.supplier || r.vendor_name || "",
        note: r.note || "", qty: Number(r.qty ?? 1),
        unit: Number(r.unit_cost_cny ?? (r.currency && r.currency !== "CNY" ? NaN : r.unit_cost ?? 0)),
      }));
  }
  const items = [...rows(materials, "자재"), ...rows(operations, "공정")];
  if (items.some(x => !Number.isFinite(x.qty) || x.qty < 0 || !Number.isFinite(x.unit) || x.unit < 0))
    throw new QuoteError("Costing의 수량과 CNY 단가를 확인해 주세요.");
  const base = String(c.base_currency || c.default_currency || c.currency || "CNY").toUpperCase();
  const local = value(c.total_cost_local);
  const usd = value(c.total_cost_usd);
  const cost: QuoteCost | undefined = items.length
    ? { source: "costing", currency: "CNY", unit: costingTotal(items), items, packaging: "unknown" }
    : local != null && local > 0 && (base === "USD" || base === "CNY")
    ? { source: "costing", currency: base, unit: local, packaging: "unknown" }
    : usd != null && usd > 0 ? { source: "costing", currency: "USD", unit: usd, packaging: "unknown" } : undefined;
  if (cost) Object.assign(cost, {
    source_id: id, source_updated_at: c.updated_at, copied_at: new Date().toISOString(),
    details: { version: c.version, base_qty: c.base_qty },
  });
  return {
    id: randomUUID(),
    style_no: c.style_no || "",
    image_url: photo,
    description: "",
    qty: 1,
    unit: "pc",
    offer_price: value(c.offer_usd ?? c.offer_price_usd),
    target_price: null,
    remarks: "",
    costing_id: c.id,
    cost,
    internal: { costing_snapshot: c, copied_at: new Date().toISOString() },
    tiers: [],
  };
}
function developmentPhoto(images: unknown): string | undefined {
  return Array.isArray(images) ? images.find(
    (url): url is string => typeof url === "string" && /^https?:\/\//i.test(url),
  ) : undefined;
}

export async function copyDevelopment(style: string) {
  const product = checkDb(await db.from("product_development_headers").select("*")
    .eq("style_no", style.trim().toUpperCase()).eq("is_deleted", false).maybeSingle());
  if (!product) throw new QuoteError("Product Development에서 스타일을 찾지 못했습니다.", 404);
  const [materials, operations] = await Promise.all([
    db.from("product_development_materials").select("*").eq("product_id", product.id),
    db.from("product_development_operations").select("*").eq("product_id", product.id),
  ]);
  const rows = [...(checkDb(materials) || []), ...(checkDb(operations) || [])].filter((r: any) => !r.is_deleted);
  if (!rows.length) throw new QuoteError("등록된 자재·공정 원가가 없습니다.", 409);
  const currency = product.currency || "CNY";
  if (currency !== "CNY" && currency !== "USD") throw new QuoteError("CNY 또는 USD 원가를 확인해 주세요.");
  const cost: QuoteCost = {
    source: "development", currency, packaging: "unknown",
    unit: Number(rows.reduce((sum, r) => sum + Number(r.qty || 0) * Number(r.unit_cost || 0), 0).toFixed(8)),
    source_id: product.id, source_updated_at: product.updated_at, copied_at: new Date().toISOString(), details: rows,
  };
  return { cost, image_url: developmentPhoto(product.image_urls) ?? "", spec: product.size_text || "" };
}
export async function quotePolicy(buyerId?: string | null) {
  const scopes = buyerId && UUID.test(buyerId) ? ["default", buyerId] : ["default"];
  const rows = checkDb(await db.from("quotation_pricing_settings").select("scope,fx,target,floor").in("scope", scopes).eq("inherited", false)) || [];
  return normalizeQuotePolicy(rows.find((r: any) => r.scope === buyerId) || rows.find((r: any) => r.scope === "default"));
}
export async function prepareQuote(value: any, current?: QuoteDocument) {
  const d = normalizeQuote(value);
  const priorPolicy = current?.header.buyer_id === d.header.buyer_id ? current?.pricing : undefined;
  const refreshPolicy = value.apply_pricing_defaults === true;
  const defaults = priorPolicy && !refreshPolicy ? priorPolicy : await quotePolicy(d.header.buyer_id);
  d.pricing = normalizeQuotePolicy({ ...defaults, fx: d.pricing?.fx ?? defaults.fx });
  for (const l of d.lines) {
    const prior = current?.lines.find((x) => x.id === l.id);
    const raw = value.lines.find((x: any) => x.id === l.id);
    const request = raw?.cost_request;
    l.image_url = prior?.style_no.trim().toUpperCase() === l.style_no.trim().toUpperCase()
      ? prior.image_url : undefined;
    if (request?.source === "development") {
      if (String(request.id).toUpperCase() !== l.style_no.toUpperCase())
        throw new QuoteError("선택한 PD 원가와 스타일이 다릅니다.");
      const copy = await copyDevelopment(l.style_no);
      if (raw.cost?.source_updated_at !== copy.cost.source_updated_at)
        throw new QuoteError("PD 원가를 다시 불러와 확인해 주세요.", 409);
      l.cost = copy.cost;
      l.image_url ||= copy.image_url || undefined;
      l.spec ||= copy.spec;
      l.costing_id = null;
    } else if (request?.source === "costing" || (l.costing_id && l.costing_id !== prior?.costing_id)) {
      const copy = await copyCosting(request?.id || l.costing_id!);
      l.costing_id = copy.costing_id;
      l.internal = copy.internal;
      l.cost = copy.cost;
      l.image_url = copy.image_url || l.image_url;
      if (raw.cost?.items && JSON.stringify(raw.cost.items) !== JSON.stringify(copy.cost?.items))
        throw new QuoteError("Costing 상세 내역이 변경되었습니다. 다시 불러와 주세요.", 409);
      const expected = raw.internal?.costing_snapshot;
      if (expected && (expected.updated_at !== copy.internal.costing_snapshot.updated_at ||
        Number(expected.version) !== Number(copy.internal.costing_snapshot.version)))
        throw new QuoteError("Costing이 변경되었습니다. 원가 버전을 다시 선택해 주세요.", 409);
      if (raw.cost?.source_updated_at && raw.cost.source_updated_at !== copy.cost?.source_updated_at)
        throw new QuoteError("Costing 원가를 다시 불러와 확인해 주세요.", 409);
    } else if (prior) {
      l.internal = prior.internal || {};
      if (!l.cost && raw?.cost?.source === prior.cost?.source) l.cost = prior.cost;
    }
    if (l.cost?.source === "costing" && l.cost.items?.length) {
      const changes = raw.cost?.adjustments ?? l.cost.adjustments ?? {};
      const ids = new Set(l.cost.items.map(x => x.id));
      if (typeof changes !== "object" || Array.isArray(changes) ||
          Object.entries(changes).some(([id, n]) => !ids.has(id) || typeof n !== "number" ||
            !Number.isFinite(n) || n < 0 || n > 1e9))
        throw new QuoteError("견적의 원가 항목과 조정 단가를 확인해 주세요.");
      l.cost = adjustCosting(l.cost, changes);
    }
    if (l.cost && ["included", "excluded", "unknown"].includes(raw?.cost?.packaging))
      l.cost = { ...l.cost, packaging: raw.cost.packaging };
    if (l.tiers.some((t) => t.packaging_cost && l.cost?.packaging !== "excluded"))
      throw new QuoteError("팩 포장비를 더하려면 기준 원가에서 포장이 제외되어 있어야 합니다.");
  }
  if (d.evidence?.length && !current)
    throw new QuoteError("견적을 먼저 저장한 뒤 원가표를 선택해 주세요.");
  const missing = d.lines.filter((line) => !line.image_url);
  const styles = [...new Set(missing.map((line) => line.style_no.toUpperCase()))];
  if (styles.length) {
    const result = await db.from("product_development_headers").select("style_no,image_urls")
      .in("style_no", styles).eq("is_deleted", false);
    // A photo lookup is optional for manually entered or preview-only styles.
    if (!result.error) {
      const images = new Map<string, string>();
      for (const product of result.data || []) {
        const image = developmentPhoto(product.image_urls);
        if (image) images.set(product.style_no, image);
      }
      for (const line of missing) line.image_url = images.get(line.style_no.toUpperCase());
    }
  }
  return d;
}
export async function resolveBuyer(d: QuoteDocument) {
  if (!d.header.buyer_id) {
    if (!d.header.buyer_name) throw new QuoteError("바이어를 선택해 주세요.");
    return;
  }
  const b = checkDb(
    await db
      .from("companies")
      .select("*")
      .eq("id", d.header.buyer_id)
      .maybeSingle(),
  );
  if (!b || b.is_deleted) throw new QuoteError("바이어를 확인해 주세요.");
  d.header.buyer_code = b.code || "";
  d.header.buyer_name = b.company_name || b.name || b.company_name_en || "";
  if (!d.header.buyer_name)
    throw new QuoteError("바이어 이름을 확인해 주세요.");
}
