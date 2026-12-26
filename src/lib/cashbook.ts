export function positiveAmount(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

export function transferAmounts(from: unknown, to: unknown, rate: unknown, fx: boolean) {
  const debit = positiveAmount(from)
  if (!debit) return null
  if (!fx) return { debit, credit: debit }
  const hasRate = rate != null && String(rate).trim() !== ''
  const exchangeRate = positiveAmount(rate)
  if (hasRate && !exchangeRate) return null
  const credit = exchangeRate ? positiveAmount(debit * exchangeRate) : positiveAmount(to)
  return credit ? { debit, credit } : null
}

export type CashbookFilter = { account: string; currency: string; purpose: string; query: string }
export const emptyCashbookFilter: CashbookFilter = { account: '', currency: '', purpose: '', query: '' }

type Transaction = {
  tx_date: string
  account_id?: string
  account_code: string
  account_name: string
  currency: string
  in_out: 'IN' | 'OUT'
  amount: number
  purpose_code?: string | null
  description: string
  memo?: string | null
  counterparty_name?: string | null
}
type Account = {
  account_id?: string
  id?: string
  account_code: string
  currency: string
  opening_balance_date?: string | null
  opening_balance?: number
}

export function cashbookRows<T extends Transaction>(rows: T[], accounts: Account[], filters: CashbookFilter) {
  const account = accounts.find((row) => (row.account_id || row.id) === filters.account)
  const query = filters.query.trim().toLowerCase()
  return rows.filter((row) => {
    if (
      filters.account &&
      (row.account_id ? row.account_id !== filters.account : row.account_code !== account?.account_code)
    )
      return false
    if (filters.currency && row.currency !== filters.currency) return false
    if (filters.purpose && row.purpose_code !== filters.purpose) return false
    return (
      !query ||
      [row.description, row.memo, row.counterparty_name, row.account_name, row.account_code].some((value) =>
        value?.toLowerCase().includes(query),
      )
    )
  })
}

// Opening is the balance at the start of its effective date. Sum cents to avoid floating-point drift.
export function dailyCashbook<T extends Transaction>(accounts: Account[], rows: T[], date: string) {
  const balances = new Map<string, { previous: number; income: number; expense: number }>()
  const byId = new Map(accounts.map((account) => [account.account_id || account.id, account]))
  const byCode = new Map(accounts.map((account) => [account.account_code, account]))
  const totals = (currency: string) => {
    let result = balances.get(currency)
    if (!result) {
      result = { previous: 0, income: 0, expense: 0 }
      balances.set(currency, result)
    }
    return result
  }
  for (const account of accounts) {
    const balance = totals(account.currency)
    if (!account.opening_balance_date || account.opening_balance_date <= date) {
      balance.previous += Math.round(Number(account.opening_balance || 0) * 100)
    }
  }
  const daily: T[] = []
  for (const row of rows) {
    const account = row.account_id ? byId.get(row.account_id) : byCode.get(row.account_code)
    if (
      !account ||
      row.tx_date > date ||
      (account.opening_balance_date && row.tx_date < account.opening_balance_date)
    )
      continue
    const balance = totals(row.currency)
    const amount = Math.round(Number(row.amount) * 100)
    if (row.tx_date < date) {
      balance.previous += row.in_out === 'IN' ? amount : -amount
    } else {
      if (row.in_out === 'IN') balance.income += amount
      else balance.expense += amount
      daily.push(row)
    }
  }
  // The API orders by date, creation time and ID descending.
  return { balances, daily: daily.reverse() }
}

export async function fetchCashbookRows<T extends { id: string }>(signal: AbortSignal): Promise<T[]> {
  const rows: T[] = []
  const ids = new Set<string>()
  while (true) {
    const response = await fetch('/api/finance/cash-ledger?limit=200&offset=' + rows.length, {
      cache: 'no-store',
      signal,
    })
    const page = await response.json()
    if (!response.ok || !page.ok || !Array.isArray(page.items))
      throw new Error(page.error || 'Failed to load ledger')
    if (page.items.length === 0) return rows
    for (const row of page.items) {
      if (!row.id || ids.has(row.id)) throw new Error('Cashbook changed during loading. Refresh to retry.')
      ids.add(row.id)
      rows.push(row)
    }
  }
}
