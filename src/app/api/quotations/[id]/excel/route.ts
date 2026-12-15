import ExcelJS from "exceljs";
import { quoteActor, quoteFailure, readQuote } from "@/lib/generalQuoteServer";
import { commercialQuote } from "@/lib/generalQuoteRules";
export const dynamic = "force-dynamic";
async function workbookImage(value: string) {
  if (!value || !process.env.NEXT_PUBLIC_SUPABASE_URL) return null;
  try {
    const url = new URL(value);
    const storage = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (url.origin !== storage.origin || !url.pathname.startsWith("/storage/v1/object/public/style-images/"))
      return null;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000) });
    const mime = response.headers.get("content-type")?.split(";")[0];
    const extension = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpeg" : null;
    if (!response.ok || !extension || Number(response.headers.get("content-length") || 0) > 2_000_000)
      return null;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 2_000_000) return null;
    return { base64: Buffer.from(bytes).toString("base64"), extension } as const;
  } catch {
    return null;
  }
}
export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    await quoteActor();
    const s = await readQuote(
        params.id,
        new URL(req.url).searchParams.get("version_id") || undefined,
      ),
      d = commercialQuote(
        s.document,
        s.quotation.quotation_no,
        s.version.version_no,
        s.version.status,
      ),
      w = new ExcelJS.Workbook(),
      sheet = w.addWorksheet("Quotation");
    sheet.columns = [
      { width: 20 },
      { width: 32 },
      { width: 15 },
      { width: 12 },
      { width: 20 },
      { width: 22 },
      { width: 15 },
    ];
    sheet.mergeCells("A1:F1");
    const draft = d.status === "DRAFT";
    sheet.getCell("A1").value = draft ? "QUOTATION — DRAFT" : "QUOTATION";
    sheet.getCell("A1").font = { bold: true, size: 18, ...(draft ? { color: { argb: "FFB91C1C" } } : {}) };
    sheet.addRow([
      "Quotation",
      d.quotation_no,
      "Version",
      d.version_no,
      "Status",
      d.status,
    ]);
    sheet.addRow([
      "Buyer",
      d.buyer_name,
      "Date",
      d.quotation_date,
      "Valid Until",
      d.valid_until,
    ]);
    sheet.addRow(["Subject", d.subject, "Brand", d.brand, "Terms", d.incoterm]);
    sheet.addRow(["Currency", d.currency]);
    sheet.addRow([]);
    const hr = sheet.addRow([
      "Style",
      "Description",
      "Qty",
      "Unit",
      "Offer / Unit",
      "Amount",
      "Image",
    ]);
    hr.font = { bold: true, color: { argb: "FFFFFFFF" } };
    hr.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF203B5C" },
    };
    const images = new Map<string, Awaited<ReturnType<typeof workbookImage>>>();
    const urls = [...new Set(d.lines.map((line) => line.image_url).filter(Boolean))];
    for (let offset = 0; offset < urls.length; offset += 12)
      await Promise.all(urls.slice(offset, offset + 12).map(async (url) => { images.set(url, await workbookImage(url)); }));
    for (const l of d.lines) {
      const row = sheet.addRow([
        l.style_no,
        [l.buyer_item_no, l.description, l.spec].filter(Boolean).join("\n"),
        l.qty,
        l.unit,
        l.offer_price,
        l.offer_price == null ? null : l.amount,
      ]);
      row.getCell(5).numFmt = "0.###############";
      row.getCell(6).numFmt = "0.00";
      row.getCell(2).alignment = { wrapText: true, vertical: "top" };
      const image = images.get(l.image_url);
      if (image) {
        row.height = 58;
        sheet.addImage(w.addImage(image), { tl: { col: 6.08, row: row.number - 0.95 }, ext: { width: 82, height: 68 } });
      }
      if (l.remarks) sheet.addRow(["", l.remarks]);
      for (const t of l.tiers) {
        const r = sheet.addRow([
          "MOQ " + t.qty,
          [t.pcs_per_pkg ? t.pcs_per_pkg + " PCS/PKG" : "", t.pack_contents, t.ship_from].filter(Boolean).join(" · "),
          t.qty,
          t.pcs_per_pkg ? "pkg" : l.unit,
          t.offer_price,
          t.remarks,
        ]);
        r.getCell(5).numFmt = "0.###############";
      }
    }
    sheet
      .addRow([
        "Total (" + d.currency + ")",
        "",
        "",
        "",
        "",
        d.lines.reduce((n, l) => n + l.amount, 0),
      ])
      .getCell(6).numFmt = "0.00";
    sheet.addRow(["Remarks", d.remarks]);
    sheet.pageSetup = {
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    };
    const bytes = await w.xlsx.writeBuffer();
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":
          'attachment; filename="JM_Quote_' +
          String(d.quotation_no).replace(/[^A-Za-z0-9_-]/g, "_") +
          "_Rev" +
          d.version_no +
          (draft ? "_DRAFT" : "") +
          '.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return quoteFailure(e);
  }
}
