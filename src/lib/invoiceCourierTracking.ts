import { invoiceShipmentIds } from "@/lib/shippingQuantityGuard";
import { loadShipmentCourierTracking } from "@/lib/shipmentCourierTracking";

type ShipmentReference = { shipment_id?: string | null; is_deleted?: boolean | null };

export async function loadInvoiceCourierTracking(
  invoice: ShipmentReference & { id: string },
  lines: ShipmentReference[] = [],
): Promise<string[]> {
  const shipmentIds = new Set(await invoiceShipmentIds(invoice));
  for (const line of lines) {
    if (!line.is_deleted && line.shipment_id) shipmentIds.add(line.shipment_id);
  }
  return loadShipmentCourierTracking(Array.from(shipmentIds));
}
