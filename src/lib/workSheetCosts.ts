import { plannedFxRate, type PlannedFx } from "@/lib/plannedFx";

type Amount = number | string | null | undefined;

export type WorkSheetCostLine = {
  qty?: Amount;
  actual_qty?: Amount;
  actual_unit?: Amount;
  actual_amt?: Amount;
  production_mode?: string | null;
  outsourcing_type?: string | null;
  vendor_id?: string | null;
  vendor_currency?: string | null;
  vendor_unit_cost_local?: Amount;
  vendor_unit_cost_usd?: Amount;
  actual_vendor_unit_cost_local?: Amount;
  actual_vendor_unit_cost_usd?: Amount;
  internal_material_cost?: Amount;
  material_currency?: string | null;
  inhouse_extra_material_actual?: Amount;
  inhouse_extra_processing_actual?: Amount;
  fx_rate?: Amount;
  actual_fx_rate?: Amount;
  planned_material_fx_rate?: Amount;
  po_planned_fx?: PlannedFx | null;
  actual_material_fx_rate?: Amount;
  sales_fx_rate?: Amount;
  planned_unit_cost_usd?: Amount;
  actual_unit_cost_usd?: Amount;
  cost_basis_version?: number | null;
  actual_cost_confirmed?: boolean | null;
};

type Material = { is_deleted?: boolean | null; note?: string | null; actual_qty?: Amount; actual_unit_cost?: Amount };
type CostState = "missing" | "partial" | "fx" | "ready";

export function costNumber(value: Amount): number | null {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function costToUsd(value: Amount, currency: string | null | undefined, fx: Amount): number | null {
  const amount = costNumber(value);
  const code = currency?.trim().toUpperCase();
  if (amount === null || !code) return null;
  if (code === "USD" || amount === 0) return amount;
  const rate = costNumber(fx);
  return rate ? Math.round((amount / rate) * 1e6) / 1e6 : null;
}

export function extractQtyFromNote(note?: string | null) {
  return costNumber(note?.match(/\bQTY\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)\b/i)?.[1]);
}

export function extractUnitCostFromNote(note?: string | null) {
  return costNumber(note?.match(/\bUNIT[_\s-]*COST\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)\b/i)?.[1]);
}

function summarize(parts: { amount: number | null; usd: number | null }[], partial: boolean) {
  const count = parts.filter(part => part.amount !== null).length;
  const state: CostState = partial ? "partial"
    : count === 0 ? "missing"
    : count !== parts.length ? "partial"
    : parts.some(part => part.usd === null) ? "fx"
    : "ready";
  return { state, usd: state === "ready" ? parts.reduce((sum, part) => sum + (part.usd ?? 0), 0) : null };
}

export function calculateWorkSheetCosts(line: WorkSheetCostLine, materials: Material[]) {
  const outsourced = (line.production_mode ?? (line.vendor_id ? "OUTSOURCED" : "IN_HOUSE")) === "OUTSOURCED";
  const processing = outsourced && line.outsourcing_type === "PROCESSING";
  const currency = line.vendor_currency?.trim().toUpperCase();
  const parts = materials.filter(material => !material.is_deleted);
  const plannedItems = parts.map(material => {
    const qty = extractQtyFromNote(material.note);
    const cost = extractUnitCostFromNote(material.note);
    return qty === null || cost === null ? null : qty * cost;
  });
  const actualItems = parts.map(material => {
    const cost = costNumber(material.actual_unit_cost);
    const qty = costNumber(material.actual_qty) ?? extractQtyFromNote(material.note) ?? 1;
    return cost === null ? null : qty * cost;
  });
  const total = (values: (number | null)[]) =>
    values.some(value => value !== null) ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
  const materialOverride = processing ? costNumber(line.internal_material_cost) : null;
  const plannedMaterial = materialOverride ?? total(plannedItems);
  const actualMaterial = total(actualItems);
  const qty = costNumber(line.qty) ?? 0;
  const extraTotal = outsourced ? null : total([costNumber(line.inhouse_extra_material_actual), costNumber(line.inhouse_extra_processing_actual)]);
  const extraMaterial = extraTotal !== null && qty > 0 ? extraTotal / qty : null;
  const materialCurrency = line.material_currency?.trim().toUpperCase() || "CNY";
  const plannedMaterialFx = line.po_planned_fx ? plannedFxRate(line.po_planned_fx, materialCurrency) : line.planned_material_fx_rate ?? ((!outsourced || materialCurrency === currency) ? line.fx_rate : null);
  const actualMaterialFx = line.actual_material_fx_rate ?? ((!outsourced || materialCurrency === currency) ? line.actual_fx_rate : null);
  const plannedVendor = costNumber(line.vendor_unit_cost_local);
  const actualVendor = costNumber(line.actual_vendor_unit_cost_local);
  const vendorPlannedUsd = outsourced ? costToUsd(plannedVendor, currency, line.po_planned_fx ? plannedFxRate(line.po_planned_fx, currency) : line.fx_rate) : null;
  const vendorActualUsd = outsourced ? costToUsd(actualVendor, currency, line.actual_fx_rate) : null;
  const plannedComponents = outsourced ? [{ amount: plannedVendor, usd: vendorPlannedUsd }] : [];
  const actualComponents = outsourced ? [{ amount: actualVendor, usd: vendorActualUsd }] : [];
  const usesMaterials = !outsourced || processing;
  if (usesMaterials) {
    plannedComponents.push({ amount: plannedMaterial, usd: costToUsd(plannedMaterial, materialCurrency, plannedMaterialFx) });
    if (parts.length || extraMaterial === null || processing) {
      actualComponents.push({ amount: actualMaterial, usd: costToUsd(actualMaterial, materialCurrency, actualMaterialFx) });
    }
    if (extraTotal !== null) {
      actualComponents.push({ amount: extraTotal, usd: costToUsd(extraMaterial, "CNY",
        materialCurrency === "CNY" ? actualMaterialFx : line.actual_fx_rate) });
    }
  }
  const planned = summarize(plannedComponents, usesMaterials && materialOverride === null &&
    plannedMaterial !== null && plannedItems.some(value => value === null));
  const actual = summarize(actualComponents, usesMaterials && actualMaterial !== null &&
    actualItems.some(value => value === null));

  const actualUnit = actual.state === "ready" ? (outsourced ? actual.usd : (materialCurrency === "CNY" ? (actualMaterial ?? 0) + (extraMaterial ?? 0) : null)) : null;
  const fields = {
    cost_basis_version: 1,
    vendor_unit_cost_usd: vendorPlannedUsd,
    actual_vendor_unit_cost_usd: vendorActualUsd,
    planned_unit_cost_usd: planned.usd,
    actual_unit_cost_usd: actual.usd,
    actual_unit: actualUnit,
    actual_qty: qty,
    actual_amt: actualUnit === null ? null : Math.round(actualUnit * qty * 10000) / 10000,
  };
  return { planned, actual, fields };
}

export function storedWorkSheetCosts(line: WorkSheetCostLine | null | undefined, orderQty: Amount) {
  if (!line) return { plannedUsd: null, actualUsd: null };
  if (line.cost_basis_version === 1) {
    return { plannedUsd: costNumber(line.planned_unit_cost_usd), actualUsd: costNumber(line.actual_unit_cost_usd) };
  }
  const outsourced = (line.production_mode ?? (line.vendor_id ? "OUTSOURCED" : "IN_HOUSE")) === "OUTSOURCED";
  const currency = line.vendor_currency?.trim().toUpperCase();
  if (outsourced && line.outsourcing_type === "PROCESSING") {
    // Legacy processing totals can contain mixed currencies or partial actual costs.
    return { plannedUsd: null, actualUsd: null };
  }
  const qty = costNumber(line.actual_qty) || costNumber(orderQty);
  const storedTotal = costNumber(line.actual_amt);
  const legacyUnit = costNumber(line.actual_unit) ?? (storedTotal !== null && qty ? storedTotal / qty : null);
  if (outsourced) {
    return {
      plannedUsd: costToUsd(line.vendor_unit_cost_local, currency, line.fx_rate)
        ?? (line.vendor_unit_cost_local == null && currency ? costNumber(line.vendor_unit_cost_usd) : null),
      actualUsd: costToUsd(line.actual_vendor_unit_cost_local, currency, line.actual_fx_rate ?? line.fx_rate)
        ?? (line.actual_vendor_unit_cost_local == null ? (costNumber(line.actual_vendor_unit_cost_usd) ?? (legacyUnit || null)) : null),
    };
  }
  // Historical records used zero for missing actual cost.
  return { plannedUsd: null, actualUsd: legacyUnit ? costToUsd(legacyUnit, "CNY", line.actual_fx_rate ?? line.fx_rate) : null };
}

export function costForQuantity(unitUsd: number | null, qty: Amount): number | null {
  const quantity = costNumber(qty);
  return unitUsd === null || quantity === null ? null : unitUsd * quantity;
}

export function marginForUnit(salesUsd: number | null, costUsd: number | null) {
  if (salesUsd === null || salesUsd <= 0 || costUsd === null) return null;
  return { amount: salesUsd - costUsd, pct: ((salesUsd - costUsd) / salesUsd) * 100 };
}
