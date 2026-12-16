import { quoteLayout, headerSpan } from "@/lib/quoteLayout";
import ExcelJS from "exceljs";
import {
  db,
  quoteActor,
  quoteFailure,
  readQuote,
} from "@/lib/generalQuoteServer";
import { commercialQuote } from "@/lib/generalQuoteRules";
import {
  quotationLinePhoto,
  type QuotePhotoAttachment,
} from "@/lib/quotationPhotos";
export const dynamic = "force-dynamic";
async function workbookImage(value: string) {
  if (!value || !process.env.NEXT_PUBLIC_SUPABASE_URL) return null;
  try {
    const url = new URL(value);
    const storage = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (
      url.origin !== storage.origin ||
      !/^\/storage\/v1\/object\/public\/(style-images|costing-images)\//.test(
        url.pathname,
      )
    )
      return null;
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    const mime = response.headers.get("content-type")?.split(";")[0];
    const extension =
      mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpeg" : null;
    if (
      !response.ok ||
      (!extension && mime !== "image/webp") ||
      Number(response.headers.get("content-length") || 0) > 2_000_000
    )
      return null;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 2_000_000) return null;
    if (!extension) {
      const sharp = (await import("sharp")).default;
      const png = await sharp(Buffer.from(bytes), {
        limitInputPixels: 25_000_000,
      })
        .resize(300, 300, { fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer();
      return { base64: png.toString("base64"), extension: "png" as const };
    }
    return {
      base64: Buffer.from(bytes).toString("base64"),
      extension,
    } as const;
  } catch {
    return null;
  }
}

async function workbookAttachment(file: QuotePhotoAttachment) {
  const extension = /\.png$/i.test(file.file_name)
    ? "png"
    : /\.jpe?g$/i.test(file.file_name)
      ? "jpeg"
      : null;
  if (!extension || Number(file.file_size) > 10_485_760) return null;
  try {
    const result = await db.storage
      .from(file.bucket_name)
      .download(file.file_path);
    if (result.error || !result.data || result.data.size > 10_485_760)
      return null;
    return {
      base64: Buffer.from(await result.data.arrayBuffer()).toString("base64"),
      extension,
    } as const;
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
    const draft = d.status === "DRAFT";
    const photos = s.document.lines.map((line) =>
      quotationLinePhoto(line, s.files),
    );
    const downloads = new Map<string, ReturnType<typeof workbookImage>>();
    function resolvePhoto(photo: (typeof photos)[number]) {
      if (!photo) return null;
      const key = photo.file?.id ?? photo.url;
      if (!key) return null;
      const existing = downloads.get(key);
      if (existing) return existing;
      const request = photo.file
        ? workbookAttachment(photo.file)
        : workbookImage(key);
      downloads.set(key, request);
      return request;
    }
    for (let offset = 0; offset < photos.length; offset += 12)
      await Promise.all(photos.slice(offset, offset + 12).map(resolvePhoto));
    const layout = quoteLayout(d);
    const n = Math.max(...layout.sections.map((g) => g.columns.length));
    const widths = Array.from({ length: n }, (_, i) =>
      Math.max(11, ...layout.sections.map((g) => g.columns[i]?.width || 0)),
    );
    widths[0] = 6;
    if (n < 10) widths[n - 1] = 17;
    sheet.columns = widths.map((width) => ({ width }));
    sheet.pageSetup = {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: {
        left: 0.23,
        right: 0.23,
        top: 0.3,
        bottom: 0.3,
        header: 0.1,
        footer: 0.1,
      },
    };
    const navy = "FF183451",
      light = "FFE7EFF6",
      white = "FFFFFFFF";
    function band(
      r: number,
      a: number,
      b: number,
      value: string | Date | number,
      bg = white,
      fg = navy,
      size = 10,
      bold = false,
    ) {
      if (a < b) sheet.mergeCells(r, a, r, b);
      const c = sheet.getCell(r, a);
      c.value = value;
      c.font = { name: "Calibri", size, bold, color: { argb: fg } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
      c.alignment = { vertical: "middle", wrapText: true, indent: 1 };
      if (value instanceof Date) c.numFmt = "yyyy-mm-dd";
      const width = widths.slice(a - 1, b).reduce((x, y) => x + y, 0);
      const lines =
        value instanceof Date
          ? 1
          : String(value)
              .split("\n")
              .reduce(
                (sum, t) =>
                  sum + Math.max(1, Math.ceil(t.length / (width * 0.82))),
                0,
              );
      const row = sheet.getRow(r);
      row.height = Math.max(row.height || 0, (size + 4) * lines + 3);
      return c;
    }
    band(
      1,
      1,
      n,
      draft ? "QUOTATION — DRAFT" : "QUOTATION",
      navy,
      white,
      16,
      true,
    );
    band(
      2,
      1,
      n,
      ["JM International", d.contact].filter(Boolean).join("     |     "),
      white,
      navy,
      12,
      true,
    );
    const split = Math.min(n - 3, Math.ceil(n * 0.6));
    layout.meta.forEach(([a, b, c, e], i) => {
      band(i + 3, 1, 2, a, light, navy, 10, true);
      band(i + 3, 3, split, b);
      band(i + 3, split + 1, split + 2, c, light, navy, 10, true);
      band(
        i + 3,
        split + 3,
        n,
        /^\d{4}-\d{2}-\d{2}$/.test(e) ? new Date(e + "T00:00:00Z") : e,
      );
    });
    let r = 7;
    for (const section of layout.sections) {
      const { columns, rows } = section;
      const double = columns.some((c) => c.sub);
      band(r++, 1, n, section.caption, light, navy, 11, true);
      const h = r++;
      if (double) r++;
      if (layout.sections.length === 1)
        sheet.pageSetup.printTitlesRow = "7:" + (r - 1);
      columns.forEach((col, i) => {
        const span = headerSpan(columns, i);
        const align = {
          horizontal: "center",
          vertical: "middle",
          wrapText: true,
        } as const;
        if (span) {
          band(h, i + 1, i + span, col.title, navy, white, 10, true).alignment =
            align;
          if (double && !col.sub) sheet.mergeCells(h, i + 1, h + 1, i + 1);
        }
        if (col.sub)
          band(h + 1, i + 1, i + 1, col.sub, light, navy, 9, true).alignment =
            align;
      });
      for (const { index, cells } of rows) {
        const row = sheet.getRow(r);
        row.height = 45;
        cells.forEach((v, i) => {
          const cell = band(
            r,
            i + 1,
            i + 1,
            v,
            index % 2 ? "FFF3F7FA" : white,
            navy,
            10,
            i === 1,
          );
          cell.alignment = {
            vertical: "middle",
            horizontal: i === 3 || i === 4 ? "left" : "center",
            wrapText: true,
          };
          cell.border = {
            bottom: { style: "thin", color: { argb: "FFD5E0EA" } },
          };
          if (columns[i].money) cell.numFmt = "0.00";
        });
        const image = await resolvePhoto(photos[index]);
        if (image) {
          try {
            const sharp = (await import("sharp")).default;
            const png = await sharp(Buffer.from(image.base64, "base64"), {
              limitInputPixels: 25000000,
            })
              .rotate()
              .resize(156, 104, { fit: "contain", background: "white" })
              .png()
              .toBuffer();
            // Two-cell anchors support editAs in OOXML. Offsets are EMUs (96 dpi).
            const anchor = (x: number, y: number) =>
              ({
                nativeCol: 2,
                nativeRow: r - 1,
                nativeColOff: x * 9525,
                nativeRowOff: y * 9525,
              }) as ExcelJS.Anchor;
            sheet.addImage(
              w.addImage({ base64: png.toString("base64"), extension: "png" }),
              {
                tl: anchor(8, 4),
                br: anchor(86, 56),
                editAs: "oneCell",
              },
            );
          } catch {
            row.getCell(3).value = "—";
          }
        }
        r++;
      }
    }
    if (layout.total != null) {
      band(r, 1, 8, "Total (" + d.currency + ")", light, navy, 11, true);
      band(r++, 9, 9, layout.total, light, navy, 11, true).numFmt = "0.00";
    }
    band(r++, 1, n, "Remarks", navy, white, 10, true);
    layout.remarks.forEach((note, i) => band(r++, 1, n, i + 1 + ". " + note));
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
