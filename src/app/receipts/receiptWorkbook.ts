import { Workbook, type Cell, type Worksheet } from "exceljs";

const blue = "FFDDE6F0";
const mint = "FFE1F2ED";
const money = "#,##0.00;[Red](#,##0.00);0.00";
const dateFormat = "yyyy-mm-dd";

function fill(cell: Cell, color: string) {
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
}

function report(title: string, widths: number[], header: number, last: string) {
  const book = new Workbook();
  book.creator = "JM International";
  const sheet = book.addWorksheet(title, {
    views: [{ state: "frozen", ySplit: header, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      printTitlesRow: header + ":" + header,
      margins: {
        left: 0.3,
        right: 0.3,
        top: 0.45,
        bottom: 0.5,
        header: 0.2,
        footer: 0.2,
      },
    },
    headerFooter: {
      oddFooter: "&LJM INTERNATIONAL  /  " + title + "&R&P of &N",
    },
  });
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });
  sheet.properties.defaultRowHeight = 20;
  function line(row: number, text: string, size: number) {
    sheet.mergeCells("A" + row + ":" + last + row);
    const cell = sheet.getCell(row, 1);
    cell.value = text;
    cell.font = {
      name: "Calibri",
      bold: true,
      size,
      color: { argb: "FF172D40" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    sheet.getRow(row).height = size + 10;
  }
  line(1, "JM INTERNATIONAL", 14);
  line(2, title.toUpperCase(), 12);
  return { book, sheet, line };
}

function tableRow(
  sheet: Worksheet,
  index: number,
  values: (string | number | Date | null)[],
  type: "head" | "body" | "total",
  left: number[] = [],
) {
  const row = sheet.getRow(index);
  row.values = values;
  row.height = type === "head" ? 32 : 23;
  values.forEach((value, i) => {
    const c = row.getCell(i + 1);
    const numeric = typeof value === "number";
    c.font = { name: "Calibri", size: 10, bold: type !== "body" };
    c.alignment = {
      vertical: "middle",
      wrapText: !numeric,
      horizontal:
        type === "head"
          ? "center"
          : numeric
            ? "right"
            : left.includes(i + 1)
              ? "left"
              : "center",
    };
    if (numeric) c.numFmt = money;
    if (value instanceof Date) c.numFmt = dateFormat;
    const edge = { style: "thin" as const, color: { argb: "FFD5DEE6" } };
    c.border = { top: edge, bottom: edge, left: edge, right: edge };
    if (type !== "body") fill(c, type === "head" ? blue : mint);
    if (type === "body" && typeof value === "string") {
      row.height = Math.min(
        400,
        Math.max(
          row.height,
          textHeight(value, sheet.getColumn(i + 1).width || 15),
        ),
      );
    }
  });
}

function textHeight(value: string, width: number) {
  const lines = value
    .split(/\r?\n/)
    .reduce(
      (n, t) =>
        n +
        Math.max(
          1,
          Math.ceil(
            t.replace(/[^\x00-\x7F]/g, "xx").length / Math.max(1, width - 2),
          ),
        ),
      0,
    );
  return lines * 15 + 7;
}

function day(text: string) {
  if (!text) return null;
  const date = new Date(text + "T00:00:00Z");
  return Number.isFinite(date.getTime()) &&
    date.toISOString().startsWith(text + "T")
    ? date
    : text;
}

type Entry = {
  buyer: string;
  bank: string;
  deposit: string;
  method: string;
  reference: string;
  note: string;
  gross: number;
  ourFee: number;
  buyerFee: number;
  claim: number;
  net: number;
  applied: number;
  difference: number;
  invoices: {
    id: string;
    no: string;
    date: string;
    amount: number;
    balance: number;
    selected: boolean;
    applied: number;
  }[];
};

export function receiptWorkbook(data: Entry) {
  const { sheet, book, line } = report(
    "Receipt Allocation",
    [27, 18, 19, 19, 16, 21],
    12,
    "F",
  );
  function info(
    row: number,
    col: number,
    label: string,
    value: string | Date | null,
    end: number,
  ) {
    const c = sheet.getCell(row, col);
    c.value = label;
    c.font = { name: "Calibri", size: 10, bold: true };
    c.alignment = { vertical: "middle" };
    sheet.mergeCells(row, col + 1, row, end);
    const v = sheet.getCell(row, col + 1);
    v.value = value;
    v.font = { name: "Calibri", size: 10 };
    v.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    if (value instanceof Date) v.numFmt = dateFormat;
    const width = Array.from(
      { length: end - col },
      (_, i) => sheet.getColumn(col + i + 1).width || 10,
    ).reduce((a, b) => a + b, 0);
    const r = sheet.getRow(row);
    r.height = Math.max(
      r.height || 22,
      typeof value === "string" ? textHeight(value, width) : 22,
    );
  }
  info(3, 1, "Buyer", data.buyer, 3);
  info(3, 4, "Deposit date", day(data.deposit), 6);
  info(4, 1, "Bank account", data.bank, 3);
  info(4, 4, "Method", data.method, 6);
  info(5, 1, "Reference no.", data.reference, 6);
  info(6, 1, "Note", data.note, 6);
  sheet.getRow(7).height = 8;
  tableRow(
    sheet,
    8,
    [
      "Gross received",
      "Our bank fee",
      "Buyer bank fee",
      "Claim deduction",
      "Net received",
      "Difference",
    ],
    "head",
  );
  tableRow(
    sheet,
    9,
    [
      data.gross,
      data.ourFee,
      data.buyerFee,
      data.claim,
      data.net,
      data.difference,
    ],
    "total",
  );
  sheet.getCell("E9").value = {
    formula: "ROUND(A9-SUM(B9:D9),2)",
    result: data.net,
  };
  sheet.getCell("F9").value = {
    formula: "ROUND(E9-F" + (13 + data.invoices.length) + ",2)",
    result: data.difference,
  };
  sheet.addConditionalFormatting({
    ref: "F9",
    rules: [
      {
        type: "expression",
        priority: 1,
        formulae: ["F9<>0"],
        style: {
          fill: {
            type: "pattern",
            pattern: "solid",
            bgColor: { argb: "FFFFE6D5" },
          },
          font: { bold: true, color: { argb: "FF9A360C" } },
        },
      },
    ],
  });
  sheet.getRow(10).height = 8;
  line(11, "Invoice allocation", 11);
  tableRow(
    sheet,
    12,
    [
      "Invoice no.",
      "Invoice date",
      "Invoice total",
      "Balance",
      "Selected",
      "Applied",
    ],
    "head",
  );
  sheet.getColumn(7).hidden = true;
  sheet.getCell("G12").value = "Invoice ID";
  data.invoices.forEach((inv, i) => {
    tableRow(
      sheet,
      13 + i,
      [
        inv.no,
        day(inv.date),
        inv.amount,
        inv.balance,
        inv.selected ? "Y" : "",
        inv.applied,
      ],
      "body",
      [1],
    );
    sheet.getCell(13 + i, 7).value = inv.id;
  });
  const end = 12 + data.invoices.length;
  tableRow(
    sheet,
    end + 1,
    ["Applied total", null, null, null, null, data.applied],
    "total",
    [1],
  );
  if (data.invoices.length)
    sheet.getCell(end + 1, 6).value = {
      formula: "ROUND(SUM(F13:F" + end + "),2)",
      result: data.applied,
    };
  sheet.pageSetup.printArea = "A1:F" + (end + 1);
  return book;
}

export function historyWorkbook(
  buyer: string,
  count: number,
  rows: (string | number)[][],
) {
  const { book, sheet, line } = report(
    "Receipt History",
    [15, 27, 12, 13, 19, 23, 15, 15, 15, 14, 13, 13, 14, 16, 32, 27],
    5,
    "P",
  );
  line(
    3,
    buyer +
      "   /   " +
      count +
      " receipts   /   " +
      rows.length +
      " detail rows",
    10,
  );
  sheet.getRow(4).height = 8;
  tableRow(
    sheet,
    5,
    [
      "Deposit date",
      "Buyer",
      "Code",
      "Method",
      "Reference no.",
      "Invoice no.",
      "Invoice date",
      "Invoice total",
      "Applied",
      "Write-off",
      "Our bank fee",
      "Buyer bank fee",
      "Claim deduction",
      "Settled",
      "Note",
      "Created at",
    ],
    "head",
  );
  rows.forEach((values, i) => {
    const row = values.map((v, j) => (j === 0 || j === 6 ? day(String(v)) : v));
    tableRow(sheet, 6 + i, row, "body", [2, 5, 6, 15]);
  });
  sheet.autoFilter = "A5:P" + (5 + rows.length);
  sheet.pageSetup.printArea = "A1:P" + (5 + rows.length);
  return book;
}
