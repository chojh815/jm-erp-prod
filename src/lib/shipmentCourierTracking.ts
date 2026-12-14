import { normalizeCourierCarrier } from "@/lib/courierCarrier";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

type ShipmentTrackingLine = {
  shipment_id?: string | null;
  is_deleted?: boolean | null;
  ship_mode?: string | null;
  mode?: string | null;
  tracking_no?: string | null;
  courier_tracking_no?: string | null;
  carrier?: string | null;
  courier_carrier?: string | null;
};
type TrackingEntry = { trackingNo: string; carrier: string };
const inactiveStatuses = new Set(["CANCELLED", "CANCELED", "DELETED", "VOID"]);

function text(value: unknown): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed === "-" ? "" : trimmed;
}

function isCourierMode(mode: string): boolean {
  return !mode || /\b(COURIER|EXPRESS|DHL|FEDEX|UPS)\b/i.test(mode);
}

export async function loadShipmentCourierTracking(
  ids: string[],
  loadedLines?: ShipmentTrackingLine[],
): Promise<string[]> {
  if (!ids.length) return [];

  const [shipments, shipmentLines] = await Promise.all([
    supabaseAdmin.from("shipments").select("*").in("id", ids),
    loadedLines
      ? Promise.resolve({ data: loadedLines, error: null })
      : supabaseAdmin.from("shipment_lines").select("*").in("shipment_id", ids),
  ]);
  if (shipments.error || shipmentLines.error) {
    throw new Error(shipments.error?.message ?? shipmentLines.error?.message);
  }

  const entries = new Map<string, TrackingEntry>();
  const add = (trackingNo: string, carrierValue: unknown) => {
    if (!trackingNo) return;
    const key = trackingNo.toUpperCase();
    const carrier = normalizeCourierCarrier(text(carrierValue));
    if (!entries.has(key) || (!entries.get(key)?.carrier && carrier)) {
      entries.set(key, { carrier, trackingNo });
    }
  };

  for (const shipment of shipments.data ?? []) {
    if (shipment.is_deleted || inactiveStatuses.has(text(shipment.status).toUpperCase())) continue;
    const mode = text(shipment.ship_mode) || text(shipment.mode);
    const headerTracking = text(shipment.tracking_no) || text(shipment.courier_tracking_no);
    const headerCarrier = text(shipment.carrier) || text(shipment.courier_carrier);

    for (const line of shipmentLines.data ?? []) {
      if (line.is_deleted || line.shipment_id !== shipment.id) continue;
      if (!isCourierMode(text(line.ship_mode) || text(line.mode) || mode)) continue;
      const tracking = text(line.tracking_no) || text(line.courier_tracking_no);
      const carrier = text(line.carrier) || text(line.courier_carrier) ||
        (!headerTracking || headerTracking === tracking ? headerCarrier : "");
      add(tracking, carrier);
    }
    if (isCourierMode(mode)) add(headerTracking, headerCarrier);
  }

  return Array.from(entries.values(), ({ trackingNo, carrier }) =>
    carrier ? "Courier: " + carrier + " | Tracking #: " + trackingNo : "Tracking #: " + trackingNo,
  );
}
