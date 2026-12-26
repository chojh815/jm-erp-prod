const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const ExcelJS = require('exceljs')

function moduleFor(path, imports = {}) {
  const source = fs.readFileSync(path, 'utf8')
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  })
  const exports = {}
  Function('exports', 'require', result.outputText)(exports, (key) => imports[key] || require(key))
  return exports
}

const book = moduleFor('src/lib/cashbook.ts')
const accounts = [
  {
    account_id: 'a',
    account_code: 'A',
    account_name: 'A',
    currency: 'USD',
    opening_balance: 300,
    opening_balance_date: '2026-12-01',
    current_balance: 910,
  },
  {
    account_id: 'b',
    account_code: 'B',
    account_name: 'B',
    currency: 'KRW',
    opening_balance: 200,
    current_balance: 200,
  },
]
function row(id, date, amount, direction, description) {
  return {
    ...accounts[0],
    id: String(id),
    tx_date: date,
    amount,
    description,
    in_out: direction,
    purpose_code: 'OTHER',
  }
}
const rows = [
  row(1, '2026-12-21', 5, 'IN', 'future'),
  row(2, '2026-12-20', 10, 'OUT', 'fee'),
  row(3, '2026-12-20', 14, 'IN', 'payment'),
  ...Array.from({ length: 601 }, (_, i) => row(i + 4, '2026-12-19', 1, 'IN', 'earlier')),
  row(605, '2026-11-30', 99, 'IN', 'before opening'),
]

test('FX accepts either input and rejects invalid or missing amounts', () => {
  for (const invalid of ['', 0, -1, 'NaN', Infinity]) {
    assert.equal(book.transferAmounts(100, invalid, '', true), null)
    assert.equal(book.transferAmounts(100, '', invalid, true), null)
  }
  assert.equal(book.transferAmounts(100, '', 1350, true).credit, 135000)
  assert.equal(book.transferAmounts(100, 134500, '', true).credit, 134500)
  assert.equal(book.transferAmounts(100, '', '', false).credit, 100)
})

test('API rejects incomplete FX before calling the transfer procedure', async () => {
  let calls = 0
  const db = {
    from() {
      return {
        select() {
          return this
        },
        in() {
          return this
        },
        eq(field) {
          if (field === 'is_deleted') return this
          return { data: accounts.map((a) => ({ id: a.account_id, currency: a.currency })) }
        },
      }
    },
    rpc(name, params) {
      calls++
      return { data: params.p_to_amount }
    },
  }
  const api = moduleFor('src/app/api/finance/transfers/route.ts', {
    '@/lib/cashbook': book,
    '@/lib/supabaseAdmin': { supabaseAdmin: db },
    'next/server': { NextResponse: { json: (body, opts) => ({ ...body, status: opts?.status || 200 }) } },
  })
  const submit = (body) =>
    api.POST({
      json: async () => ({ from_account_id: 'a', to_account_id: 'b', from_amount: 100, mode: 'FX', ...body }),
    })
  assert.equal((await submit({})).status, 400)
  assert.equal((await submit({ to_amount: 0 })).status, 400)
  assert.equal(calls, 0)
  assert.equal((await submit({ fx_rate: 1350 })).id, 135000)
  assert.equal((await submit({ to_amount: 134500 })).id, 134500)
})

test('Complete history across server pages, including short pages and failed loads', async (t) => {
  t.mock.method(global, 'fetch', async (url) => {
    const offset = Number(new URL(url, 'https://erp.test').searchParams.get('offset'))
    return { ok: true, json: async () => ({ ok: true, items: rows.slice(offset, offset + 137) }) }
  })
  const loaded = await book.fetchCashbookRows(new AbortController().signal)
  assert.deepEqual(loaded, rows)
  assert.equal(
    book.cashbookRows(loaded, accounts, { ...book.emptyCashbookFilter, query: 'earlier' }).length,
    601,
  )
  assert.equal(book.cashbookRows(loaded, accounts, book.emptyCashbookFilter).length, 605)
  t.mock.restoreAll()
  t.mock.method(global, 'fetch', async () => ({ ok: false, json: async () => ({ error: 'Unavailable' }) }))
  await assert.rejects(book.fetchCashbookRows(new AbortController().signal), /Unavailable/)
})

test('Excel uses prior-day balance and actual running balances despite a search filter', async () => {
  const page = fs.readFileSync('src/app/finance/cashbook/page.tsx', 'utf8')
  const start = page.indexOf('  async function exportCashbookExcel()')
  const end = page.indexOf('  async function exportCashbookPdf()', start)
  const compiled = ts.transpileModule(page.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText
  const getExport = Function(
    'require',
    'context',
    'with (context) {' + compiled + 'return exportCashbookExcel}',
  )
  const labels = Function(
    page
      .slice(page.indexOf('const excelLabels ='), page.indexOf('function accountId('))
      .replace('} as const', '}') + 'return excelLabels',
  )()
  const context = {
    excelLang: 'ko',
    excelLabels: labels,
    scopedAccounts: accounts,
    rows,
    reportDay: '2026-12-20',
    reportDate: () => '2026-12-26',
    accountId: (a) => a.account_id,
    purposeExcelLabel: (code) => code,
    scopedTotals: accounts.map((account) => ({
      currency: account.currency,
      total: account.current_balance,
      accounts: [account],
    })),
    ...book,
  }
  for (const query of ['', 'fee']) {
    context.filters = { ...book.emptyCashbookFilter, query }
    context.visibleRows = book.cashbookRows(rows, accounts, context.filters)
    let file
    context.downloadBlob = (blob) => {
      file = blob
    }
    await getExport(require, context)()
    const output = new ExcelJS.Workbook()
    await output.xlsx.load(await file.arrayBuffer())
    const report = output.getWorksheet('금전출납부')
    assert.deepEqual(report.getRow(5).values.slice(1), ['USD', 901, 14, 10, 905])
    assert.deepEqual(report.getRow(6).values.slice(1), ['KRW', 200, 0, 0, 200])
    assert.equal(report.getCell(query ? 'G10' : 'G11').value, 905)
    assert.equal(output.getWorksheet('원장데이터').rowCount, query ? 5 : 609)
    assert.equal(output.getWorksheet('요약').getCell('B5').value, 910)
  }
})
