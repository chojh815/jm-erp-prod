import { DEFAULT_QUOTE_POLICY, type PackPrice, type QuoteCost, type QuotePolicy } from "@/lib/quotePricing";

export class QuoteError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type QuoteTier = PackPrice & {
  id: string;
  qty: number;
  offer_price: number | null;
  ship_from: string;
  remarks: string;
  metrics?: ReturnType<typeof import("@/lib/quotePricing").quotePrice>;
};
export type QuoteLine = {
  mold_usd?: number | null;
  mold_rmb?: number | null;
  id: string;
  style_no: string;
  description: string;
  qty: number;
  unit: string;
  offer_price: number | null;
  target_price: number | null;
  remarks: string;
  costing_id: string | null;
  internal: Record<string, any>;
  tiers: QuoteTier[];
  buyer_item_no?: string;
  material?: string;
  spec?: string;
  image_url?: string;
  cost?: QuoteCost;
  cost_request?: { source: "development" | "costing"; id: string };
  discount_reason?: string;
  metrics?: ReturnType<typeof import("@/lib/quotePricing").quotePrice>;
};
export type QuoteDocument = {
  header: {
    buyer_id: string | null;
    buyer_code: string;
    buyer_name: string;
    brand: string;
    subject: string;
    quotation_date: string;
    received_at: string;
    valid_until: string;
    currency: string;
    contact?: string;
    lead_time?: string;
    payment_terms?: string;
    incoterm: string;
    remarks: string;
  };
  lines: QuoteLine[];
  pricing?: QuotePolicy;
  evidence?: number[];
  dispatch?: { date: string; method: "EMAIL" | "WECHAT" };
  requires_review: boolean;
  source_note: string;
};
const text = (v: any, max = 500) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
function numeric(v: any, label: string, integer = false): number | null {
  if (v == null || v === "") return null;
  if (!["number", "string"].includes(typeof v))
    throw new QuoteError(label + " 값이 잘못되었습니다.");
  const n = Number(v);
  if (
    !Number.isFinite(n) ||
    n < 0 ||
    n > 1e10 ||
    (integer && !Number.isSafeInteger(n))
  )
    throw new QuoteError(label + " 값은 유효한 0 이상의 숫자여야 합니다.");
  return n;
}
export function quoteDate(v: any, required = false) {
  const s = text(v, 30);
  if (!s && !required) return "";
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    !Number.isFinite(new Date(s + "T00:00:00Z").getTime()) ||
    new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s
  )
    throw new QuoteError("올바른 날짜가 필요합니다.");
  return s;
}
export function defaultQuoteExpiry(date: string) {
  if (!date) return "";
  const expiry = new Date(quoteDate(date, true) + "T00:00:00Z");
  const day = expiry.getUTCDate();
  expiry.setUTCMonth(expiry.getUTCMonth() + 7, 0);
  expiry.setUTCDate(Math.min(day, expiry.getUTCDate()));
  if (expiry.getUTCFullYear() > 9999) throw new QuoteError("견적 날짜를 확인해 주세요.");
  return expiry.toISOString().slice(0, 10);
}
export function normalizeQuotePolicy(input: Partial<QuotePolicy> | undefined): QuotePolicy {
  const fx = numeric(input?.fx, "CNY / USD") ?? DEFAULT_QUOTE_POLICY.fx;
  const target = numeric(input?.target, "목표 배수") ?? DEFAULT_QUOTE_POLICY.target;
  const floor = numeric(input?.floor, "빨간색 기준 배수") ?? DEFAULT_QUOTE_POLICY.floor;
  if (fx < 0.000001 || floor < 0.000001 || target <= floor)
    throw new QuoteError("환율과 경고 기준은 0.000001 이상이며 목표 배수는 경고 기준보다 커야 합니다.");
  return { fx, target, floor };
}
export function normalizeQuote(value: any): QuoteDocument {
  const h = value?.header || {},
    currency = text(h.currency || "USD", 10).toUpperCase();
  if (
    !["USD", "CNY", "EUR", "GBP", "JPY", "KRW", "HKD", "AUD", "CAD"].includes(
      currency,
    )
  )
    throw new QuoteError("지원하지 않는 견적 통화입니다.");
  const buyer = h.buyer_id ? text(h.buyer_id) : null;
  if (buyer && !UUID.test(buyer))
    throw new QuoteError("올바른 바이어가 필요합니다.");
  if (
    !Array.isArray(value?.lines) ||
    !value.lines.length ||
    value.lines.length > 100
  )
    throw new QuoteError("견적 행은 1~100개여야 합니다.");
  const ids = new Set<string>(),
    tierIds = new Set<string>();
  const lines = value.lines.map((l: any): QuoteLine => {
    const id = text(l.id);
    if (!UUID.test(id) || ids.has(id))
      throw new QuoteError("행 ID가 잘못되었거나 중복입니다.");
    ids.add(id);
    const qty = numeric(l.qty, "수량", true);
    if (!qty || qty > 1e8) throw new QuoteError("수량은 양의 정수여야 합니다.");
    const style = text(l.style_no, 200);
    if (!style) throw new QuoteError("Style No가 필요합니다.");
    const costing = l.costing_id ? text(l.costing_id) : null;
    if (costing && !UUID.test(costing))
      throw new QuoteError("올바른 Costing ID가 필요합니다.");
    const incoming = l.tiers ?? [];
    if (!Array.isArray(incoming) || incoming.length > 50)
      throw new QuoteError("수량별 가격은 최대 50개입니다.");
    const tierKeys = new Set<string>();
    const tiers = incoming.map((t: any): QuoteTier => {
      const tid = text(t.id),
        q = numeric(t.qty, "MOQ", true),
        ship = text(t.ship_from, 100),
        pcs = numeric(t.pcs_per_pkg, "PCS / PKG", true),
        contents = text(t.pack_contents, 180),
        key = JSON.stringify([q, ship, pcs, contents.toLowerCase()]);
      if (pcs === 0 || (pcs != null && pcs > 100000))
        throw new QuoteError("팩당 수량을 확인해 주세요.");
      if (
        !UUID.test(tid) ||
        tierIds.has(tid) ||
        !q ||
        q > 1e8 ||
        tierKeys.has(key)
      )
        throw new QuoteError("MOQ 행의 ID·수량·선적지 중복을 확인해 주세요.");
      tierIds.add(tid);
      tierKeys.add(key);
      return {
        id: tid,
        qty: q,
        offer_price: numeric(t.offer_price, "수량별 오퍼"),
        ship_from: ship,
        remarks: text(t.remarks, 1000),
        ...(pcs != null ? {
          pcs_per_pkg: pcs, pack_contents: contents,
          accessory_cost: numeric(t.accessory_cost, "팩당 추가 부자재 원가"),
          packaging_cost: numeric(t.packaging_cost, "팩당 포장비"),
          cost_override: numeric(t.cost_override, "팩 보정 원가"),
        } : {}),
      };
    });
    const price = numeric(l.offer_price, "오퍼 단가");
    if (price !== null && qty * price > 9e12)
      throw new QuoteError("견적 행 금액이 허용 범위를 초과합니다.");
    const rawCost = l.cost;
    const direct = rawCost?.source === "direct" ? numeric(rawCost.unit, "개당 원가") : null;
    const packaging = rawCost?.packaging;
    return {
      ...(direct != null ? { cost: {
        source: "direct" as const, unit: direct,
        currency: rawCost.currency === "USD" ? "USD" as const : "CNY" as const,
        packaging: packaging === "included" || packaging === "excluded" ? packaging : "unknown" as const,
      } } : {}),
      id,
      style_no: style,
      buyer_item_no: text(l.buyer_item_no, 150),
      ...quoteDetails({spec: text(l.spec, 2000), material: l.material == null ? undefined : text(l.material, 2000)}),
      mold_usd: numeric(l.mold_usd, "금형비 USD"),
      mold_rmb: numeric(l.mold_rmb, "금형비 RMB"),
      discount_reason: text(l.discount_reason, 1000),
      description: text(l.description, 2000),
      qty,
      unit: text(l.unit || "pc", 30),
      offer_price: price,
      target_price: numeric(l.target_price, "타깃 단가"),
      remarks: text(l.remarks, 2000),
      costing_id: costing,
      internal: {},
      tiers,
    };
  });
  return {
    header: {
      buyer_id: buyer,
      buyer_code: text(h.buyer_code, 100),
      buyer_name: text(h.buyer_name, 200),
      brand: text(h.brand, 200),
      subject: text(h.subject, 300),
      quotation_date: quoteDate(h.quotation_date, true),
      received_at: quoteDate(h.received_at),
      valid_until: quoteDate(h.valid_until),
      currency,
      contact: text(h.contact, 240),
      lead_time: text(h.lead_time, 240),
      payment_terms: text(h.payment_terms, 240),
      incoterm: text(h.incoterm || "FOB", 200),
      remarks: text(h.remarks ?? h.notes, 5000),
    },
    lines,
    ...(value.pricing ? { pricing: normalizeQuotePolicy(value.pricing) } : {}),
    evidence: [...new Set<number>((Array.isArray(value.evidence) ? value.evidence : [])
      .map(Number).filter((n: number) => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b),
    requires_review: !!value.requires_review,
    source_note: text(value.source_note, 1000),
  };
}
export function assertQuoteReady(d: QuoteDocument) {
  if (!d.lines.length) throw new QuoteError("견적 행이 필요합니다.", 409);
  if (d.requires_review)
    throw new QuoteError("기존 가격 출처를 확인하고 저장해 주세요.", 409);
  if (!d.header.buyer_name && !d.header.buyer_id)
    throw new QuoteError("바이어 정보가 필요합니다.");
  if (
    d.lines.some(
      (l) =>
        (!(l.tiers.length && l.offer_price == null) && (l.offer_price == null || l.offer_price <= 0)) ||
        l.tiers.some((t) => t.offer_price == null || t.offer_price <= 0),
    )
  )
    throw new QuoteError(
      "모든 행과 MOQ에 양의 최종 오퍼 단가가 필요합니다.",
      409,
    );
}
// Older revisions stored both Material and Spec under spec. Only infer
// unambiguous material names when the separate field is absent.
export function quoteDetails(l: Pick<QuoteLine,"spec"|"material">) {
  const spec = (l.spec || "").trim();
  if (l.material == null && /^(?:zinc(?: alloy)?|stainless steel|steel|iron|brass|copper|alumin[i]?um|nylon|polyester|cotton|silicone|rubber|resin|plastic|acrylic|leather|PU|PVC|ABS|PET|TPU|아연|아연합금|스테인리스|황동|나일론|가죽)$/i.test(spec))
    return { material: spec, spec: "" };
  return { material: (l.material || "").trim(), spec };
}
export function commercialQuote(
  d: QuoteDocument,
  qno: string,
  versionNo: number,
  status: string,
) {
  assertQuoteReady(d);
  return {
    contact: d.header.contact,
    lead_time: d.header.lead_time,
    payment_terms: d.header.payment_terms,
    buyer_name: d.header.buyer_name,
    subject: d.header.subject,
    brand: d.header.brand,
    currency: d.header.currency,
    incoterm: d.header.incoterm,
    quotation_date: d.header.quotation_date,
    valid_until: d.header.valid_until,
    remarks: d.header.remarks,
    quotation_no: qno,
    version_no: versionNo,
    status,
    lines: d.lines.map((l) => ({
      moldRequired: !!(l.mold_rmb || l.mold_usd),
      moldUSD: l.mold_usd,
      style_no: l.style_no,
      buyer_item_no: l.buyer_item_no || "",
      ...quoteDetails(l),
      image_url: l.image_url || "",
      description: l.description,
      qty: l.qty,
      unit: l.unit,
      offer_price: l.offer_price,
      amount: Math.round(l.qty * (l.offer_price ?? 0) * 100) / 100,
      remarks: l.remarks,
      tiers: l.tiers.map((t) => ({
        qty: t.qty,
        pcs_per_pkg: t.pcs_per_pkg,
        pack_contents: t.pack_contents,
        offer_price: t.offer_price,
        remarks: t.remarks,
      })),
    })),
  };
}
