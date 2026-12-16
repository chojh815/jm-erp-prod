export type QuotePolicy = { fx: number; target: number; floor: number };
export const DEFAULT_QUOTE_POLICY: QuotePolicy = { fx: 6.5, target: 1.5, floor: 1.35 };
export type QuoteCost = {
  items?: CostingItem[];
  adjustments?: Record<string, number>;
  source: "direct" | "development" | "costing";
  currency: "CNY" | "USD";
  unit: number;
  packaging: "included" | "excluded" | "unknown";
  source_id?: string;
  source_updated_at?: string;
  copied_at?: string;
  details?: unknown;
};
export type CostingItem = {
  id: string;
  kind: "자재" | "공정";
  name: string;
  spec: string;
  supplier: string;
  note: string;
  qty: number;
  unit: number;
};

// Same CNY per-piece basis as the Costing editor. Keep source rows immutable.
export function costingTotal(items: CostingItem[], adjustments: Record<string, number> = {}) {
  return Number(items.reduce((sum, item) =>
    sum + item.qty * (adjustments[item.id] ?? item.unit), 0).toFixed(8));
}

export function adjustCosting(cost: QuoteCost, adjustments: Record<string, number>): QuoteCost {
  if (!cost.items?.length) return cost;
  return { ...cost, adjustments, unit: costingTotal(cost.items, adjustments) };
}
export type PackPrice = {
  pcs_per_pkg?: number;
  pack_contents?: string;
  accessory_cost?: number | null;
  packaging_cost?: number | null;
  cost_override?: number | null;
};

// All stored input amounts are decimal values. Keep comparisons and the
// upward cent rounding exact even when a JS float straddles a boundary.
function decimal(n: number): [bigint, bigint] {
  const [coefficient, exponent = "0"] = String(n).toLowerCase().split("e");
  const [whole, fraction = ""] = coefficient.split(".");
  const scale = fraction.length - Number(exponent);
  const value = BigInt(whole + fraction);
  return scale < 0 ? [value * BigInt(10) ** BigInt(-scale), BigInt(1)] : [value, BigInt(10) ** BigInt(scale)];
}
function ratio(numerator: number[], denominator: number[]) {
  const multiply = (values: number[]) => values.map(decimal).reduce(
    ([a, b], [c, d]) => [a * c, b * d] as [bigint, bigint], [BigInt(1), BigInt(1)],
  );
  const [a, b] = multiply(numerator), [c, d] = multiply(denominator);
  return [a * d, b * c] as const;
}
export function quotePrice(cost: number | null, currency: "CNY" | "USD", offer: number | null, policy: QuotePolicy) {
  const fx = currency === "CNY" ? policy.fx : 1;
  if (cost == null || !Number.isFinite(cost) || cost <= 0 ||
    !Number.isFinite(fx) || fx <= 0 || !Number.isFinite(policy.target) ||
    !Number.isFinite(policy.floor) || policy.floor <= 0 || policy.target <= policy.floor)
    return { target: null, markup: null, warning: null };
  const [n, d] = ratio([cost, policy.target, 100], [fx]);
  const target = Number((n + d - BigInt(1)) / d) / 100;
  if (offer == null || !Number.isFinite(offer) || offer < 0) return { target, markup: null, warning: null };
  const [upper, upperBase] = ratio([offer, fx], [cost, policy.target]);
  const [lower, lowerBase] = ratio([offer, fx], [cost, policy.floor]);
  return { target, markup: (offer * fx) / cost, warning: upper >= upperBase ? null : lower <= lowerBase ? "red" : "yellow" } as const;
}
export function packCost(cost: QuoteCost | undefined, pack?: PackPrice): number | null {
  if (!cost || !Number.isFinite(cost.unit) || cost.unit < 0) return null;
  if (pack?.cost_override != null) return Number.isFinite(pack.cost_override) && pack.cost_override >= 0 ? pack.cost_override : null;
  if (!pack?.pcs_per_pkg) return cost.unit;
  const extra = pack.packaging_cost ?? 0;
  if (!Number.isSafeInteger(pack.pcs_per_pkg) || pack.pcs_per_pkg < 1 || !Number.isFinite(extra) || extra < 0) return null;
  if (extra && cost.packaging !== "excluded") return null;
  const [a, b] = ratio([cost.unit, pack.pcs_per_pkg], [1]);
  const [c, d] = decimal(extra);
  const accessories = pack.accessory_cost ?? 0;
  if (!Number.isFinite(accessories) || accessories < 0) return null;
  const [e, f] = decimal(accessories);
  return Number((a * d + c * b) * f + e * b * d) / Number(b * d * f);
}
type ComparableLine = {
  id: string; unit: string; qty: number; offer_price: number | null; cost?: QuoteCost;
  tiers: (PackPrice & { qty: number; ship_from: string; offer_price: number | null })[];
};
export function sharedCostWarnings(lines: ComparableLine[]) {
  const groups = new Map<string, { line: string; price: number }[]>();
  for (const line of lines) {
    const prices = [{ qty: line.qty, ship_from: "", offer_price: line.offer_price }, ...line.tiers];
    for (const price of prices) {
      const pack: PackPrice = price as PackPrice;
      const cost = packCost(line.cost, pack);
      if (cost == null || cost <= 0 || price.offer_price == null) continue;
      const key = JSON.stringify([line.cost?.currency, cost, pack.pcs_per_pkg ? "pkg" : line.unit.toLowerCase(), pack.pcs_per_pkg ?? 0, pack.pack_contents?.trim().toLowerCase() ?? "", price.qty, price.ship_from]);
      const group = groups.get(key) ?? [];
      group.push({ line: line.id, price: price.offer_price });
      groups.set(key, group);
    }
  }
  return new Set([...groups.values()].flatMap((group) =>
    new Set(group.map((entry) => entry.line)).size > 1 && new Set(group.map((entry) => entry.price)).size > 1
      ? group.map((entry) => entry.line) : [],
  ));
}
