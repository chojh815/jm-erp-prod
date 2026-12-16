import { quoteLayout, headerSpan } from "@/lib/quoteLayout";
import React from "react";
import { quoteActor, readQuote } from "@/lib/generalQuoteServer";
import { commercialQuote } from "@/lib/generalQuoteRules";
import {
  quotationAttachmentImageUrl,
  quotationLinePhoto,
} from "@/lib/quotationPhotos";
import PrintButton from "@/app/red/quotation-versions/[versionId]/pdf/PrintButton";
const formatPrice = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format;
export const dynamic = "force-dynamic";
export default async function QuotationPdf({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { version_id?: string };
}) {
  try {
    await quoteActor();
    const s = await readQuote(params.id, searchParams.version_id),
      d = commercialQuote(
        s.document,
        s.quotation.quotation_no,
        s.version.version_no,
        s.version.status,
      );
    const layout = quoteLayout(d);
    return (
      <article className="buyerQuote">
        <style
          dangerouslySetInnerHTML={{
            __html: `
    @page {size:A4 landscape;margin:8mm}
    .buyerQuote{font:10pt/1.25 Arial,sans-serif;color:#183451;background:white;margin:auto;max-width:1200px;padding:16px;overflow-wrap:anywhere}
    .buyerQuote .bar{background:#183451;color:white;font-weight:bold;padding:4px 8px}
    .buyerQuote .heading{font-size:16pt}
    .buyerQuote .brand{font-size:12pt;font-weight:bold;padding:5px 8px}
    .buyerQuote .info{display:grid;grid-template-columns:15% 45% 14% 26%;font-size:9pt}
    .buyerQuote .info>*{padding:3px 7px}
    .buyerQuote .info b,.buyerQuote .caption,.buyerQuote .sub{background:#e7eff6}
    .buyerQuote table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:9pt;font-variant-numeric:tabular-nums}
    .buyerQuote .caption{text-align:left;padding:4px 7px;font-weight:bold;margin-top:5px}
    .buyerQuote td,.buyerQuote th{text-align:center;padding:3px;white-space:pre-line;border:1px solid #d5e0ea}
    .buyerQuote td{height:14mm}
    .buyerQuote td:nth-child(2){font-weight:bold}
    .buyerQuote td:nth-child(4),.buyerQuote td:nth-child(5){text-align:left}
    .buyerQuote tbody tr:nth-child(even){background:#f3f7fa}
    .buyerQuote img{width:100%;height:12mm;object-fit:contain;display:block}
    .buyerQuote tr,.buyerQuote .end{break-inside:avoid}
    .buyerQuote .note{white-space:pre-wrap;padding:2px 7px;font-size:9pt}
    .buyerQuote .end{margin-top:6px}
    @media print{
      body:has(.buyerQuote)>:not(:has(.buyerQuote)):not(.buyerQuote),.buyerQuote .tools{display:none!important}
      body:has(.buyerQuote),body:has(.buyerQuote)>main,.buyerQuote{margin:0!important;padding:0!important;max-width:none;overflow:visible;height:auto}
      .buyerQuote{print-color-adjust:exact;-webkit-print-color-adjust:exact}
      .buyerQuote thead{display:table-header-group}
    }`,
          }}
        />
        <div className="tools" style={{ float: "right" }}>
          <PrintButton />
        </div>
        <div className="bar heading">
          QUOTATION {d.status === "DRAFT" ? "— DRAFT" : ""}
        </div>
        <div className="brand">
          JM International {d.contact && " | " + d.contact}
        </div>
        <div className="info">
          {layout.meta.map(([a, b, c, e]) => (
            <React.Fragment key={a}>
              <b>{a}</b>
              <span>{b}</span>
              <b>{c}</b>
              <span>{e}</span>
            </React.Fragment>
          ))}
        </div>
        {layout.sections.map(({ caption, columns, rows }, j) => {
          const width = columns.reduce((n, c) => n + c.width, 0);
          const double = columns.some((c) => c.sub);
          return (
            <table key={j}>
              <colgroup>
                {columns.map((c, k) => (
                  <col
                    key={k}
                    style={{ width: (100 * c.width) / width + "%" }}
                  />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className="caption" colSpan={columns.length}>
                    {caption}
                  </th>
                </tr>
                <tr className="bar">
                  {columns.map((c, k) => {
                    const span = headerSpan(columns, k);
                    return span ? (
                      <th
                        key={k}
                        colSpan={span}
                        rowSpan={double && !c.sub ? 2 : 1}
                      >
                        {c.title}
                      </th>
                    ) : null;
                  })}
                </tr>
                {double && (
                  <tr className="sub">
                    {columns.map((c, k) =>
                      c.sub ? <th key={k}>{c.sub}</th> : null,
                    )}
                  </tr>
                )}
              </thead>
              <tbody>
                {rows.map(({ index, cells }) => {
                  const photo = quotationLinePhoto(
                    s.document.lines[index],
                    s.files,
                  );
                  const url =
                    photo?.url ||
                    (photo?.file
                      ? quotationAttachmentImageUrl(
                          params.id,
                          s.version.id,
                          photo.file.id,
                        )
                      : "");
                  return (
                    <tr key={index}>
                      {cells.map((v, k) => (
                        <td key={k}>
                          {k === 2 && url ? (
                            <img src={url} alt={d.lines[index].style_no} />
                          ) : columns[k].money && typeof v === "number" ? (
                            formatPrice(v)
                          ) : (
                            v
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          );
        })}
        {layout.total != null && (
          <div style={{ textAlign: "right", fontWeight: "bold" }}>
            Total: {d.currency} {layout.total.toFixed(2)}
          </div>
        )}
        <div className="end">
          <div className="bar">Remarks</div>
          {layout.remarks.map((note, i) => (
            <div key={i} className="note">
              {i + 1}. {note}
            </div>
          ))}
        </div>
      </article>
    );
  } catch (e: any) {
    return (
      <main className="p-8">
        <h1>견적을 출력할 수 없습니다.</h1>
        <p>{e.message}</p>
      </main>
    );
  }
}
