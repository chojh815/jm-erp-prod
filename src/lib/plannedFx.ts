export type PlannedFxRate = {
  rate: number;
  month?: string;
  source: "monthly" | "default" | "historical" | "override";
};

export type PlannedFx = {
  order_month?: string;
  CNY?: PlannedFxRate | null;
  VND?: PlannedFxRate | null;
};

export function plannedFxRate(basis: PlannedFx | null | undefined, currency: string | null | undefined) {
  const code = currency?.trim().toUpperCase();
  if (code === "USD") return 1;
  return code === "CNY" || code === "VND" ? basis?.[code]?.rate ?? null : null;
}

export function plannedFxLabel(basis: PlannedFx, currency: string) {
  const code = currency.trim().toUpperCase();
  if (code === "USD") return "USD";
  const entry = code === "CNY" || code === "VND" ? basis[code] : null;
  if (!entry) return `Missing monthly FX (${code})`;
  const source = entry.source === "override" ? "PO override"
    : entry.source === "historical" ? "Original PO rate"
    : entry.month?.slice(0, 7) ?? "Default rate";
  return `1 USD = ${entry.rate} ${code} · ${source}`;
}
