const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const { Workbook } = require("exceljs");
const source = fs.readFileSync("src/app/receipts/receiptWorkbook.ts", "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
});
const report = {};
new Function("exports", "require", compiled.outputText)(report, require);
async function reopen(book) {
  const copy = new Workbook();
  await copy.xlsx.load(await book.xlsx.writeBuffer());
  return copy.worksheets[0];
}
const data = {
  buyer: "Example · 한글",
  bank: "Bank · USD",
  deposit: "2026-12-17",
  method: "Wire",
  reference: "000501",
  note: "First\nSecond",
  gross: 1250,
  ourFee: 10,
  buyerFee: 5,
  claim: 15,
  net: 1220,
  applied: 1210,
  difference: 10,
  invoices: [
    {
      id: "abc",
      no: "00018",
      date: "2026-02-28",
      amount: 1260,
      balance: 1225,
      selected: true,
      applied: 1210,
    },
  ],
};
test("Receipt export preserves numeric allocations, dates and IDs", async () => {
  const ws = await reopen(report.receiptWorkbook(data));
  assert.equal(ws.getCell("B3").value, data.buyer);
  assert.equal(ws.getCell("E3").value.toISOString().slice(0, 10), data.deposit);
  assert.equal(ws.getCell("B5").value, "000501");
  assert.equal(ws.getCell("A13").value, "00018");
  assert.equal(ws.getCell("F13").value, 1210);
  assert.equal(ws.getCell("F14").formula, "ROUND(SUM(F13:F13),2)");
  assert.equal(ws.getCell("E9").result, 1220);
  assert.equal(ws.getCell("F9").result, 10);
  assert.equal(ws.getColumn(7).hidden, true);
  assert.equal(ws.getCell("G13").value, "abc");
  assert.equal(ws.pageSetup.fitToWidth, 1);
  assert.equal(ws.pageSetup.orientation, "landscape");
});
test("No invoices leaves a numeric zero and no circular reference", async () => {
  const ws = await reopen(
    report.receiptWorkbook({
      ...data,
      invoices: [],
      applied: 0,
      difference: 1220,
    }),
  );
  assert.equal(ws.getCell("F13").value, 0);
  assert.equal(ws.getCell("F9").formula, "ROUND(E9-F13,2)");
});
test("History has typed dates, text references, 16 filterable columns and numeric amounts", async () => {
  const ws = await reopen(
    report.historyWorkbook("All buyers", 1, [
      [
        "2026-12-16",
        "Buyer",
        "003",
        "Wire",
        "0007",
        "001",
        "",
        1200,
        1160,
        0,
        20,
        15,
        5,
        1200,
        "=literal",
        "2026-12-16T13:00:00Z",
      ],
    ]),
  );
  assert.equal(ws.autoFilter, "A5:P6");
  assert.equal(ws.views[0].ySplit, 5);
  assert.ok(ws.getCell("A6").value instanceof Date);
  assert.equal(ws.getCell("E6").value, "0007");
  assert.equal(ws.getCell("G6").value, null);
  assert.equal(ws.getCell("N6").value, 1200);
  assert.equal(ws.getCell("O6").value, "=literal");
});
