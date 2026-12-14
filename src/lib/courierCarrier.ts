export const COURIER_CARRIERS = ["FEDEX", "DHL", "UPS"] as const;

export function normalizeCourierCarrier(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  const upper = name.toUpperCase();
  return COURIER_CARRIERS.find((carrier) => carrier === upper) ?? name;
}

export function getPoCourierCarrier(
  header?: { courier_carrier?: unknown; carrier?: unknown; ship_mode?: unknown } | null,
  lineCarrier?: unknown,
): string {
  const plannedCarrier = normalizeCourierCarrier(lineCarrier) || normalizeCourierCarrier(header?.courier_carrier);
  if (plannedCarrier) return plannedCarrier;

  const mode = typeof header?.ship_mode === "string" ? header.ship_mode.trim().toUpperCase() : "";
  if (mode === "COURIER") return normalizeCourierCarrier(header?.carrier);
  return COURIER_CARRIERS.find((carrier) => carrier === mode) ?? "";
}
