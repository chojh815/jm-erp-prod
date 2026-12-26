'use client'
import MenuExport from "@/components/auth/MenuExport";
import { usePermissions } from '@/components/auth/PermissionsProvider'
import { key } from '@/config/menuAccess'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cashbookRows, dailyCashbook, emptyCashbookFilter, fetchCashbookRows, positiveAmount, transferAmounts } from '@/lib/cashbook'

type Currency = 'USD' | 'KRW' | 'CNY' | 'VND'
type EntryMode = 'DEPOSIT' | 'WITHDRAW' | 'TRANSFER' | 'FX' | 'ADJUST'
type InOut = 'IN' | 'OUT'
type OutputLang = 'ko' | 'en' | 'zh'
type PurposeGroup = 'Revenue' | 'Direct Cost' | 'Overhead' | 'Financial Cost' | 'Tax' | 'Owner / Equity' | 'Other'

type CashAccount = {
  bank_account_id?: string | null
  account_id?: string
  id?: string
  account_code: string
  account_name: string
  account_type: 'CASH' | 'BANK'
  currency: Currency
  bank_name?: string | null
  account_no?: string | null
  account_holder_name?: string | null
  swift_code?: string | null
  bank_address?: string | null
  beneficiary_address?: string | null
  bank_detail_note?: string | null
  opening_balance?: number
  opening_balance_date?: string | null
  remarks?: string | null
  current_balance?: number
  is_active?: boolean
}

type AccountForm = {
  bank_account_id: string
  account_code: string
  account_name: string
  account_type: 'CASH' | 'BANK'
  currency: Currency
  bank_name: string
  account_no: string
  account_holder_name: string
  swift_code: string
  bank_address: string
  beneficiary_address: string
  bank_detail_note: string
  opening_balance: string
  opening_balance_date: string
  remarks: string
  is_active: boolean
}

type LedgerRow = {
  account_id?: string
  memo?: string | null
  id: string
  tx_date: string
  account_code: string
  account_name: string
  in_out: InOut
  category: 'RECEIPT' | 'EXPENSE' | 'MANUAL' | 'TRANSFER' | 'FX'
  purpose_code?: string | null
  purpose_group?: string | null
  description: string
  counterparty_name?: string | null
  amount: number
  currency: Currency
  ref_type?: string | null
  ref_id?: string | null
  source_exists?: boolean
  source_deleted?: boolean
  source_status?: string | null
}

const inputCls =
  'w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500'

const compactBtn =
  'rounded-md border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50'

const emptyAccountForm: AccountForm = {
  bank_account_id: '',
  account_code: '',
  account_name: '',
  account_type: 'BANK',
  currency: 'USD',
  bank_name: '',
  account_no: '',
  account_holder_name: '',
  swift_code: '',
  bank_address: '',
  beneficiary_address: '',
  bank_detail_note: '',
  opening_balance: '0',
  opening_balance_date: '',
  remarks: '',
  is_active: true,
}

const purposeOptions: { code: string; label: string; group: PurposeGroup }[] = [
  { code: 'SALES_RECEIPT', label: 'Sales Receipt', group: 'Revenue' },
  { code: 'PURCHASE_PAYMENT', label: 'Purchase Payment', group: 'Direct Cost' },
  { code: 'FREIGHT', label: 'Freight', group: 'Direct Cost' },
  { code: 'SAMPLE_COST', label: 'Sample Cost', group: 'Direct Cost' },
  { code: 'PAYROLL', label: 'Payroll', group: 'Overhead' },
  { code: 'RENT', label: 'Rent', group: 'Overhead' },
  { code: 'UTILITIES', label: 'Utilities', group: 'Overhead' },
  { code: 'OFFICE_SUPPLIES', label: 'Office Supplies', group: 'Overhead' },
  { code: 'MEALS', label: 'Meals', group: 'Overhead' },
  { code: 'TRAVEL', label: 'Travel', group: 'Overhead' },
  { code: 'VEHICLE_MAINTENANCE', label: 'Vehicle Maintenance', group: 'Overhead' },
  { code: 'TRANSPORTATION', label: 'Transportation', group: 'Overhead' },
  { code: 'EMPLOYEE_BENEFITS', label: 'Employee Benefits', group: 'Overhead' },
  { code: 'MISC_EXPENSE', label: 'Misc Expense', group: 'Overhead' },
  { code: 'BANK_FEE', label: 'Bank Fee', group: 'Financial Cost' },
  { code: 'TAX_PAYMENT', label: 'Tax Payment', group: 'Tax' },
  { code: 'OWNER_DRAW', label: 'Owner Draw', group: 'Owner / Equity' },
  { code: 'CAPITAL_INJECTION', label: 'Capital Injection', group: 'Owner / Equity' },
  { code: 'ADJUSTMENT', label: 'Adjustment', group: 'Other' },
  { code: 'OTHER', label: 'Other', group: 'Other' },
]

const excelLabels = {
  ko: {
    exportDate: '출력일',
    cashbookSummary: '금전출납부 요약',
    cashBankAccounts: '현금 / 은행 계정',
    cashbookReport: '금전출납부',
    ledgerData: '원장데이터',
    bankDetails: '은행정보',
    buyerBankDetails: '바이어 송금 은행정보',
    currency: '통화',
    balance: '잔액',
    accountCount: '계정수',
    bankCount: '은행계정수',
    cashCount: '현금계정수',
    code: '코드',
    name: '이름',
    type: '유형',
    bank: '은행',
    accountNo: '계좌번호',
    opening: '기초잔액',
    current: '현재잔액',
    previousBalance: '전일잔액',
    todayIncome: '수입',
    todayExpense: '지출',
    cashBalance: '현잔액',
    summaryType: '구분',
    date: '날짜',
    account: '계정',
    accountName: '계정명',
    inOut: '입/출',
    category: '분류',
    purposeGroup: '계정그룹',
    purpose: '계정과목',
    description: '적요',
    counterparty: '거래처',
    amount: '금액',
    holderName: '예금주',
    swift: 'SWIFT',
    bankAddress: '은행주소',
    beneficiaryAddress: '수취인주소',
    note: '비고',
  },
  en: {
    exportDate: 'Export Date',
    cashbookSummary: 'Cashbook Summary',
    cashBankAccounts: 'Cash / Bank Accounts',
    cashbookReport: 'Cashbook Report',
    ledgerData: 'Ledger Data',
    bankDetails: 'Bank Details',
    buyerBankDetails: 'Buyer Remittance Bank Details',
    currency: 'Currency',
    balance: 'Balance',
    accountCount: 'Account Count',
    bankCount: 'Bank Count',
    cashCount: 'Cash Count',
    code: 'Code',
    name: 'Name',
    type: 'Type',
    bank: 'Bank',
    accountNo: 'Account No',
    opening: 'Opening',
    current: 'Current',
    previousBalance: 'Previous Balance',
    todayIncome: 'Income',
    todayExpense: 'Expense',
    cashBalance: 'Cash Balance',
    summaryType: 'Summary Type',
    date: 'Date',
    account: 'Account',
    accountName: 'Account Name',
    inOut: 'In/Out',
    category: 'Category',
    purposeGroup: 'Purpose Group',
    purpose: 'Purpose',
    description: 'Description',
    counterparty: 'Counterparty',
    amount: 'Amount',
    holderName: 'Holder Name',
    swift: 'SWIFT',
    bankAddress: 'Bank Address',
    beneficiaryAddress: 'Beneficiary Address',
    note: 'Note',
  },
  zh: {
    exportDate: '导出日期',
    cashbookSummary: '现金出纳账汇总',
    cashBankAccounts: '现金/银行账户',
    cashbookReport: '出纳报告',
    ledgerData: '出纳原始数据',
    bankDetails: '银行信息',
    buyerBankDetails: '买方汇款银行信息',
    currency: '币种',
    balance: '余额',
    accountCount: '账户数量',
    bankCount: '银行账户数',
    cashCount: '现金账户数',
    code: '代码',
    name: '名称',
    type: '类型',
    bank: '银行',
    accountNo: '账号',
    opening: '期初余额',
    current: '当前余额',
    previousBalance: '上期余额',
    todayIncome: '收入',
    todayExpense: '支出',
    cashBalance: '当前余额',
    summaryType: '汇总类型',
    date: '日期',
    account: '账户',
    accountName: '账户名称',
    inOut: '收入/支出',
    category: '类别',
    purposeGroup: '用途组',
    purpose: '用途',
    description: '摘要',
    counterparty: '往来单位',
    amount: '金额',
    holderName: '账户持有人',
    swift: 'SWIFT',
    bankAddress: '银行地址',
    beneficiaryAddress: '收款人地址',
    note: '备注',
  },
}

function accountId(account: CashAccount) {
  return account.account_id || account.id || ''
}

function fmtMoney(value: number | null | undefined) {
  const num = Number(value || 0)
  return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function reportDate() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function purposeLabel(code?: string | null) {
  if (!code) return ''
  return purposeOptions.find((item) => item.code === code)?.label || code
}

const purposeOutputLabels: Record<OutputLang, Record<string, string>> = {
  ko: {
    SALES_RECEIPT: '매출입금',
    PURCHASE_PAYMENT: '매입지급',
    FREIGHT: '운송비',
    SAMPLE_COST: '샘플비',
    PAYROLL: '급여',
    RENT: '임대료',
    UTILITIES: '공과금',
    OFFICE_SUPPLIES: '사무용품비',
    MEALS: '식대',
    TRAVEL: '출장비',
    VEHICLE_MAINTENANCE: '차량유지비',
    TRANSPORTATION: '교통비',
    EMPLOYEE_BENEFITS: '복리후생비',
    MISC_EXPENSE: '기타잡비',
    BANK_FEE: '은행수수료',
    TAX_PAYMENT: '세금납부',
    OWNER_DRAW: '대표인출',
    CAPITAL_INJECTION: '자본입금',
    ADJUSTMENT: '조정',
    OTHER: '기타',
  },
  en: {},
  zh: {
    SALES_RECEIPT: '销售收款',
    PURCHASE_PAYMENT: '采购付款',
    FREIGHT: '运费',
    SAMPLE_COST: '样品费',
    PAYROLL: '工资',
    RENT: '租金',
    UTILITIES: '水电费',
    OFFICE_SUPPLIES: '办公用品',
    MEALS: '餐费',
    TRAVEL: '差旅费',
    VEHICLE_MAINTENANCE: '车辆维护费',
    TRANSPORTATION: '交通费',
    EMPLOYEE_BENEFITS: '员工福利',
    MISC_EXPENSE: '杂费',
    BANK_FEE: '银行手续费',
    TAX_PAYMENT: '税金缴纳',
    OWNER_DRAW: '业主提款',
    CAPITAL_INJECTION: '资本投入',
    ADJUSTMENT: '调整',
    OTHER: '其他',
  },
}

function purposeExcelLabel(code: string | null | undefined, lang: OutputLang) {
  if (!code) return ''
  return purposeOutputLabels[lang][code] || purposeLabel(code)
}

type BankOption = {
  id: string
  account_name: string
  bank_name: string | null
  site_code: string | null
  account_no_masked: string | null
  account_holder_name: string | null
  swift_code: string | null
  currency: Currency
  opening_balance: number | null
}

export default function CashbookPage() {
  const { has } = usePermissions()
  const canReadBanks = has(key('banks'))
  const [banks, setBanks] = useState<BankOption[]>([])
  const [bankError, setBankError] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const today = reportDate()

  const [accounts, setAccounts] = useState<CashAccount[]>([])
  const [rows, setRows] = useState<LedgerRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const request = useRef<AbortController | null>(null)
  const [reportDay, setReportDay] = useState(today)
  const [page, setPage] = useState(0)
  const pageSize = 100
  const [saving, setSaving] = useState(false)
  const [deletingRowId, setDeletingRowId] = useState('')
  const [savingAccount, setSavingAccount] = useState(false)
  const [message, setMessage] = useState('')
  const [accountMessage, setAccountMessage] = useState('')

  const [mode, setMode] = useState<EntryMode>('WITHDRAW')
  const [txDate, setTxDate] = useState(today)
  const [account, setAccount] = useState('')
  const [fromAccount, setFromAccount] = useState('')
  const [toAccount, setToAccount] = useState('')
  const [amount, setAmount] = useState('')
  const [toAmount, setToAmount] = useState('')
  const [fxRate, setFxRate] = useState('')
  const [adjustDirection, setAdjustDirection] = useState<InOut>('IN')
  const [purposeCode, setPurposeCode] = useState('')
  const [description, setDescription] = useState('')
  const [counterpartyName, setCounterpartyName] = useState('')
  const [memo, setMemo] = useState('')

  const [filters, setFilters] = useState(emptyCashbookFilter)
  const [filterAccount, setFilterAccount] = useState('')
  const [filterCurrency, setFilterCurrency] = useState('')
  const [filterPurpose, setFilterPurpose] = useState('')
  const [filterQ, setFilterQ] = useState('')
  const [editingAccountId, setEditingAccountId] = useState('')
  const [showBankDetail, setShowBankDetail] = useState(false)
  const [showAccountSetup, setShowAccountSetup] = useState(false)
  const [excelLang, setExcelLang] = useState<OutputLang>('ko')
  const [accountForm, setAccountForm] = useState<AccountForm>(emptyAccountForm)

  const activeAccounts = useMemo(() => accounts.filter((x) => x.is_active !== false), [accounts])
  const selectedAccount = useMemo(() => activeAccounts.find((x) => accountId(x) === account), [activeAccounts, account])
  const selectedFrom = useMemo(() => activeAccounts.find((x) => accountId(x) === fromAccount), [activeAccounts, fromAccount])
  const selectedTo = useMemo(() => activeAccounts.find((x) => accountId(x) === toAccount), [activeAccounts, toAccount])
  const selectedPurpose = useMemo(() => purposeOptions.find((x) => x.code === purposeCode), [purposeCode])

  const totalsByCurrency = useMemo(() => {
    const map = new Map<Currency, number>()
    for (const row of activeAccounts) {
      map.set(row.currency, (map.get(row.currency) || 0) + Number(row.current_balance || 0))
    }
    return (['USD', 'KRW', 'CNY', 'VND'] as Currency[]).map((currency) => ({
      currency,
      total: map.get(currency) || 0,
    }))
  }, [activeAccounts])

  const visibleRows = useMemo(() => cashbookRows(rows, activeAccounts, filters), [rows, activeAccounts, filters])
  const scopedAccounts = activeAccounts.filter(row =>
    (!filters.account || accountId(row) === filters.account) &&
    (!filters.currency || row.currency === filters.currency)
  )
  const scopedTotals = totalsByCurrency.flatMap(({ currency }) => {
    const matching = scopedAccounts.filter(row => row.currency === currency)
    if (!matching.length) return []
    return [{ currency, total: matching.reduce((sum, row) => sum + Number(row.current_balance || 0), 0), accounts: matching }]
  })
  const canExport = !loading && !loadError && !!reportDay
  const unlinked = activeAccounts.filter(row => row.account_type === 'BANK' && !row.bank_account_id)
  const archived = accounts.filter(row => row.account_type === 'BANK' && row.is_active === false)
  const bankMode = accountForm.account_type === 'BANK'
  const editing = accounts.find(row => accountId(row) === editingAccountId)
  const linked = Boolean(accountForm.bank_account_id)
  const assigned = new Set(accounts.map(row => row.bank_account_id).filter(Boolean))
  const bankOptions = banks.filter(bank =>
    bank.id === accountForm.bank_account_id ||
    (!assigned.has(bank.id) && (!editing || editing.currency === bank.currency))
  )

  useEffect(() => {
    if (!showAccountSetup || !canReadBanks) return
    const controller = new AbortController()
    setBankError('')
    fetch('/api/bank-accounts/list?active_only=1', { cache: 'no-store', signal: controller.signal })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || !json.success || !Array.isArray(json.items)) throw new Error('Unable to load Bank Accounts.')
        if (!controller.signal.aborted) setBanks(json.items.filter((row: BankOption) =>
          ['USD', 'KRW', 'CNY', 'VND'].includes(row.currency)))
      })
      .catch(error => { if (!controller.signal.aborted) setBankError(error.message) })
    return () => controller.abort()
  }, [showAccountSetup, canReadBanks, accounts])

  const refreshAll = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    setLoading(true)
    setLoadError('')
    try {
      const [newAccounts, newRows] = await Promise.all([
        fetch('/api/finance/cash-accounts?include_archived=true', { cache: 'no-store', signal }).then(async res => {
          const json = await res.json()
          if (!res.ok || !json.ok || !Array.isArray(json.items)) throw new Error(json.error || 'Failed to load accounts')
          return json.items
        }),
        fetchCashbookRows<LedgerRow>(signal),
      ])
      if (signal.aborted) return
      setAccounts(newAccounts)
      setRows(newRows)
      setPage(0)
    } catch (error) {
      if (!signal.aborted) setLoadError(error instanceof Error ? error.message : 'Failed to load cashbook')
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [])

  function resetFilters() {
    setFilterAccount('')
    setFilterCurrency('')
    setFilterPurpose('')
    setFilterQ('')
    setFilters(emptyCashbookFilter)
    setPage(0)
    void refreshAll()
  }

  async function deleteLedgerRow(row: LedgerRow) {
    if (row.ref_type && row.source_exists && !row.source_deleted) {
      const statusText = row.source_status ? ` (status: ${row.source_status})` : ''
      setMessage(
        `This cashbook line is still linked to an active ${row.ref_type}${statusText}. Delete it from the source screen first.`
      )
      return
    }

    let refLabel = ''
    if (row.ref_type) {
      if (row.source_exists && !row.source_deleted) {
        const statusText = row.source_status ? `, status: ${row.source_status}` : ''
        refLabel = `\nLinked source is still active: ${row.ref_type}${row.ref_id ? ` (${row.ref_id})` : ''}${statusText}`
      } else if (row.source_exists && row.source_deleted) {
        refLabel = `\nOriginal source tag only: ${row.ref_type}${row.ref_id ? ` (${row.ref_id})` : ''} - source is already deleted`
      } else {
        refLabel = `\nOrphaned source tag: ${row.ref_type}${row.ref_id ? ` (${row.ref_id})` : ''} - source record was not found`
      }
    }
    const confirmed = window.confirm(
      `Delete this cashbook line?\n\n${row.tx_date} | ${row.description} | ${fmtMoney(row.amount)} ${row.currency}${refLabel}`
    )
    if (!confirmed) return

    setMessage('')
    setDeletingRowId(row.id)
    try {
      const res = await fetch(`/api/finance/cash-ledger/${row.id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Failed to delete cashbook line')
      await refreshAll()
    } catch (e: any) {
      setMessage(e?.message || 'Failed to delete cashbook line')
    } finally {
      setDeletingRowId('')
    }
  }

  useEffect(() => {
    void refreshAll()
    return () => request.current?.abort()
  }, [refreshAll])

  function resetForm() {
    setTxDate(today)
    setAccount('')
    setFromAccount('')
    setToAccount('')
    setAmount('')
    setToAmount('')
    setFxRate('')
    setAdjustDirection('IN')
    setPurposeCode('')
    setDescription('')
    setCounterpartyName('')
    setMemo('')
    setMessage('')
  }

  function resetAccountForm() {
    setEditingAccountId('')
    setShowBankDetail(false)
    setAccountForm(emptyAccountForm)
    setAccountMessage('')
  }

  function editAccount(row: CashAccount) {
    setEditingAccountId(accountId(row))
    setAccountForm({
      bank_account_id: row.bank_account_id || '',
      account_code: row.account_code || '',
      account_name: row.account_name || '',
      account_type: row.account_type || 'BANK',
      currency: row.currency || 'USD',
      bank_name: row.bank_name || '',
      account_no: row.account_no || '',
      account_holder_name: row.account_holder_name || '',
      swift_code: row.swift_code || '',
      bank_address: row.bank_address || '',
      beneficiary_address: row.beneficiary_address || '',
      bank_detail_note: row.bank_detail_note || '',
      opening_balance: String(row.opening_balance || 0),
      opening_balance_date: row.opening_balance_date || '',
      remarks: row.remarks || '',
      is_active: row.is_active ?? true,
    })
    setShowBankDetail(false)
    setAccountMessage('')
  }

  function selectBank(id: string) {
    const bank = banks.find(row => row.id === id)
    if (!bank) {
      if (editing) editAccount(editing)
      else resetAccountForm()
      return
    }
    setAccountForm({
      ...accountForm,
      bank_account_id: bank.id,
      account_code: editing?.account_code || 'BANK-' + bank.currency + '-' + bank.id.slice(0, 8).toUpperCase(),
      account_name: bank.account_name,
      bank_name: bank.bank_name || '',
      account_no: bank.account_no_masked || '',
      account_holder_name: bank.account_holder_name || '',
      swift_code: bank.swift_code || '',
      currency: bank.currency,
      opening_balance: String(bank.opening_balance ?? 0),
      opening_balance_date: '',
    })
    setAccountMessage('')
  }

  async function changeArchive(row: CashAccount) {
    const restore = row.is_active === false
    if (!restore && !window.confirm('Archive ' + row.account_code + ' in Cashbook? You can restore it later.')) return
    setSavingAccount(true)
    setAccountMessage('')
    try {
      const id = accountId(row)
      const res = await fetch('/api/finance/cash-accounts/' + id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(restore ? { restore: true } : { archive: true }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.error || 'Unable to update account status.')
      if (editingAccountId === id) resetAccountForm()
      if (id === filterAccount || id === filters.account) {
        setFilterAccount('')
        setFilters({ ...filters, account: '' })
      }
      if ([account, fromAccount, toAccount].includes(id)) resetForm()
      setAccountMessage(restore ? 'Account restored.' : 'Account archived.')
      await refreshAll()
    } catch (error) {
      setAccountMessage(error instanceof Error ? error.message : 'Unable to update account status.')
    } finally {
      setSavingAccount(false)
    }
  }

  async function saveAccount() {
    setAccountMessage('')
    if (bankMode && !linked) {
      setAccountMessage('Select a bank account to link.')
      return
    }
    if (linked && accountForm.opening_balance_date && !accountForm.opening_balance.trim()) {
      setAccountMessage('Enter the balance at the start of the selected date.')
      return
    }
    if (!accountForm.account_code.trim()) {
      setAccountMessage('Account code is required')
      return
    }
    if (!accountForm.account_name.trim()) {
      setAccountMessage('Account name is required')
      return
    }

    if (!Number.isFinite(Number(accountForm.opening_balance))) {
      setAccountMessage('Enter a valid opening balance.')
      return
    }
    const number = accountForm.account_no.replace(/[\s-]/g, '')
    if (bankMode && number && !/[*xX•]/.test(number) && activeAccounts.some(row =>
      accountId(row) !== editingAccountId &&
      row.account_type === 'BANK' &&
      row.currency === accountForm.currency &&
      row.bank_name?.trim().toLowerCase() === accountForm.bank_name.trim().toLowerCase() &&
      row.account_no?.replace(/[\s-]/g, '') === number
    )) {
      setAccountMessage('This bank account and currency already exist. Check the account list.')
      return
    }
    if (editing && linked && !editing.bank_account_id &&
        !window.confirm('Link ' + editing.account_code + ' to ' + accountForm.account_name + '? Confirm the bank, currency and account number.')) return
    setSavingAccount(true)
    try {
      const url = editingAccountId ? `/api/finance/cash-accounts/${editingAccountId}` : '/api/finance/cash-accounts'
      const method = editingAccountId ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...accountForm,
          opening_balance: Number(accountForm.opening_balance || 0),
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save account')

      resetAccountForm()
      setAccountMessage('Account saved')
      await refreshAll()
    } catch (e: any) {
      setAccountMessage(e?.message || 'Failed to save account')
    } finally {
      setSavingAccount(false)
    }
  }

  async function deleteAccount(id: string) {
    if (!window.confirm('Delete this account? Existing ledger history remains, but the account will no longer be active.')) return
    setAccountMessage('')
    try {
      const res = await fetch(`/api/finance/cash-accounts/${id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to delete account')

      if (account === id) setAccount('')
      if (fromAccount === id) setFromAccount('')
      if (toAccount === id) setToAccount('')
      if (filterAccount === id) setFilterAccount('')
      if (filters.account === id) setFilters({ ...filters, account: '' })
      resetAccountForm()
      setAccountMessage('Account deleted')
      await refreshAll()
    } catch (e: any) {
      setAccountMessage(e?.message || 'Failed to delete account')
    }
  }

  async function exportCashbookExcel() {
    const ExcelJS = await import('exceljs')
    const t = excelLabels[excelLang]
    const wb = new ExcelJS.Workbook()
    wb.creator = 'JM ERP'
    wb.created = new Date()
    const sheetNames = {
      ko: {
        summary: '요약',
        cashbookReport: '금전출납부',
        accounts: '계정',
        ledgerData: '원장데이터',
        bankDetails: '은행정보',
      },
      en: {
        summary: 'Summary',
        cashbookReport: 'Cashbook Report',
        accounts: 'Accounts',
        ledgerData: 'Ledger Data',
        bankDetails: 'Bank Details',
      },
      zh: {
        summary: '汇总',
        cashbookReport: '出纳报告',
        accounts: '账户',
        ledgerData: '出纳原始数据',
        bankDetails: '银行信息',
      },
    }[excelLang]

    const titleFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF1F4E78' } }
    const headerFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF374151' } }
    const thinBorder = {
      top: { style: 'thin' as const, color: { argb: 'FFE5E7EB' } },
      left: { style: 'thin' as const, color: { argb: 'FFE5E7EB' } },
      bottom: { style: 'thin' as const, color: { argb: 'FFE5E7EB' } },
      right: { style: 'thin' as const, color: { argb: 'FFE5E7EB' } },
    }

    function setupSheet(ws: any, title: string, columnWidths: number[]) {
      ws.mergeCells(1, 1, 1, columnWidths.length)
      const titleCell = ws.getCell(1, 1)
      titleCell.value = title
      titleCell.fill = titleFill
      titleCell.font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 14 }
      titleCell.alignment = { vertical: 'middle' }
      ws.getRow(1).height = 24

      ws.mergeCells(2, 1, 2, columnWidths.length)
      ws.getCell(2, 1).value = `${t.exportDate}: ${reportDate()}`
      ws.getCell(2, 1).font = { color: { argb: 'FF6B7280' }, size: 9 }
      ws.getRow(2).height = 18

      columnWidths.forEach((width, index) => {
        ws.getColumn(index + 1).width = width
      })
      ws.views = [{ state: 'frozen', ySplit: 3 }]
    }

    function styleTable(ws: any, headerRowNumber = 4) {
      const headerRow = ws.getRow(headerRowNumber)
      headerRow.eachCell((cell: any) => {
        cell.fill = headerFill
        cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 9 }
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        cell.border = thinBorder
      })
      ws.autoFilter = {
        from: { row: headerRowNumber, column: 1 },
        to: { row: headerRowNumber, column: ws.columnCount },
      }
      for (let rowNumber = headerRowNumber + 1; rowNumber <= ws.rowCount; rowNumber += 1) {
        const row = ws.getRow(rowNumber)
        row.height = 18
        row.eachCell((cell: any) => {
          cell.border = thinBorder
          cell.font = { size: 9 }
          cell.alignment = { vertical: 'middle', wrapText: false }
        })
      }
    }

    const { balances, daily } = dailyCashbook(scopedAccounts, rows, reportDay)
    const scope = scopedAccounts.find(row => accountId(row) === filters.account)?.account_code || filters.currency || ''
    const reportNote = {
      ko: '기준일 ' + reportDay + ' · 전일잔액과 일계는 전체 거래 기준 · 검색 및 용도는 상세 내역에만 적용',
      en: 'As of ' + reportDay + ' · Daily totals include all transactions in scope. Search and purpose filter details only.',
      zh: '账务日期 ' + reportDay + ' · 日结按所选账户全部交易计算，搜索和用途仅筛选明细。',
    }[excelLang]
    const reportRows = cashbookRows(daily, scopedAccounts, filters)

    const summary = wb.addWorksheet(sheetNames.summary)
    setupSheet(summary, t.cashbookSummary, [14, 18, 14, 18, 18, 18])
    summary.getRow(4).values = [t.currency, t.current, '', t.accountCount, t.bankCount, t.cashCount]
    scopedTotals.forEach(item => {
      const accountRows = item.accounts
      summary.addRow([
        item.currency,
        item.total,
        '',
        accountRows.length,
        accountRows.filter((row) => row.account_type === 'BANK').length,
        accountRows.filter((row) => row.account_type === 'CASH').length,
      ])
    })
    summary.getColumn(2).numFmt = '#,##0.00'
    styleTable(summary)

    const cashbookReport = wb.addWorksheet(sheetNames.cashbookReport)
    setupSheet(cashbookReport, t.cashbookReport, [12, 18, 28, 22, 16, 16, 16, 12, 22])
    cashbookReport.getCell(2, 1).value = [reportNote, scope].filter(Boolean).join(' · ')
    cashbookReport.getRow(4).values = [t.currency, t.previousBalance, t.todayIncome, t.todayExpense, t.cashBalance]
    scopedTotals.forEach(({ currency }) => {
      const { previous, income, expense } = balances.get(currency)!
      cashbookReport.addRow([currency, previous / 100, income / 100, expense / 100, (previous + income - expense) / 100])
    })
    for (let col = 2; col <= 5; col += 1) cashbookReport.getColumn(col).numFmt = '#,##0.00'
    styleTable(cashbookReport)

    const detailHeaderRow = Math.max(7, cashbookReport.rowCount + 3)
    cashbookReport.getRow(detailHeaderRow).values = [
      t.date,
      t.account,
      t.description,
      t.purpose,
      t.todayIncome,
      t.todayExpense,
      t.cashBalance,
      t.currency,
      t.counterparty,
    ]
    const runningByCurrency = new Map<string, number>()
    const selectedRows = new Set(reportRows)
    for (const row of daily) {
      const previous = runningByCurrency.get(row.currency) ?? balances.get(row.currency)!.previous
      const cents = Math.round(Number(row.amount) * 100)
      const income = row.in_out === 'IN' ? cents : 0
      const expense = row.in_out === 'OUT' ? cents : 0
      const cashBalance = previous + income - expense
      runningByCurrency.set(row.currency, cashBalance)
      if (!selectedRows.has(row)) continue
      cashbookReport.addRow([
        row.tx_date,
        `${row.account_code} / ${row.account_name}`,
        row.description,
        purposeExcelLabel(row.purpose_code, excelLang),
        income ? income / 100 : '',
        expense ? expense / 100 : '',
        cashBalance / 100,
        row.currency,
        row.counterparty_name || '',
      ])
    }
    for (let col = 5; col <= 7; col += 1) cashbookReport.getColumn(col).numFmt = '#,##0.00'
    styleTable(cashbookReport, detailHeaderRow)

    const accountsSheet = wb.addWorksheet(sheetNames.accounts)
    setupSheet(accountsSheet, t.cashBankAccounts, [16, 24, 10, 10, 22, 20, 16, 16])
    accountsSheet.getRow(4).values = [t.code, t.name, t.type, t.currency, t.bank, t.accountNo, t.opening, t.current]
    scopedAccounts.forEach((row) => {
      accountsSheet.addRow([
        row.account_code,
        row.account_name,
        row.account_type,
        row.currency,
        row.bank_name || '',
        row.account_no || '',
        Number(row.opening_balance || 0),
        Number(row.current_balance || 0),
      ])
    })
    accountsSheet.getColumn(7).numFmt = '#,##0.00'
    accountsSheet.getColumn(8).numFmt = '#,##0.00'
    styleTable(accountsSheet)

    const ledgerSheet = wb.addWorksheet(sheetNames.ledgerData)
    setupSheet(ledgerSheet, t.ledgerData, [12, 16, 24, 10, 14, 18, 22, 32, 18, 16, 10])
    ledgerSheet.getRow(4).values = [t.date, t.account, t.accountName, t.inOut, t.category, t.purposeGroup, t.purpose, t.description, t.counterparty, t.amount, t.currency]
    visibleRows.forEach((row) => {
      ledgerSheet.addRow([
        row.tx_date,
        row.account_code,
        row.account_name,
        row.in_out,
        row.category,
        row.purpose_group || '',
        purposeExcelLabel(row.purpose_code, excelLang),
        row.description,
        row.counterparty_name || '',
        Number(row.amount || 0),
        row.currency,
      ])
    })
    ledgerSheet.getColumn(10).numFmt = '#,##0.00'
    styleTable(ledgerSheet)

    const bankSheet = wb.addWorksheet(sheetNames.bankDetails)
    setupSheet(bankSheet, t.buyerBankDetails, [16, 24, 22, 22, 20, 22, 36, 36, 30])
    bankSheet.getRow(4).values = [t.code, t.name, t.bank, t.accountNo, t.holderName, t.swift, t.bankAddress, t.beneficiaryAddress, t.note]
    scopedAccounts.forEach((row) => {
      bankSheet.addRow([
        row.account_code,
        row.account_name,
        row.bank_name || '',
        row.account_no || '',
        row.account_holder_name || '',
        row.swift_code || '',
        row.bank_address || '',
        row.beneficiary_address || '',
        row.bank_detail_note || '',
      ])
    })
    styleTable(bankSheet)

    const buffer = await wb.xlsx.writeBuffer()
    downloadBlob(
      new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `cashbook_${excelLang}_${reportDay}.xlsx`
    )
  }

  async function exportCashbookPdf() {
    const [{ default: jsPDF }, autoTableModule] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ])
    const autoTable = (autoTableModule as any).default || (autoTableModule as any).autoTable
    const doc = new jsPDF({ orientation: 'landscape' })

    doc.setFontSize(14)
    doc.text('Cashbook Report', 14, 14)
    doc.setFontSize(9)
    doc.text(`Date: ${reportDate()}`, 14, 21)

    autoTable(doc, {
      startY: 26,
      head: [['Currency', 'Balance']],
      body: scopedTotals.map(item => [item.currency, fmtMoney(item.total)]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [37, 99, 235] },
      margin: { left: 14, right: 14 },
    })

    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 8,
      head: [['Code', 'Name', 'Type', 'Currency', 'Bank', 'Account No', 'Current']],
      body: scopedAccounts.map((row) => [
        row.account_code,
        row.account_name,
        row.account_type,
        row.currency,
        row.bank_name || '-',
        row.account_no || '-',
        fmtMoney(row.current_balance),
      ]),
      styles: { fontSize: 7, cellPadding: 2 },
      headStyles: { fillColor: [55, 65, 81] },
      margin: { left: 14, right: 14 },
    })

    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 8,
      head: [['Date', 'Account', 'In/Out', 'Category', 'Purpose', 'Description', 'Counterparty', 'Amount', 'Currency']],
      body: visibleRows.map((row) => [
        row.tx_date,
        `${row.account_code} ${row.account_name}`,
        row.in_out,
        row.category,
        purposeLabel(row.purpose_code) || '-',
        row.description,
        row.counterparty_name || '-',
        fmtMoney(row.amount),
        row.currency,
      ]),
      styles: { fontSize: 6.5, cellPadding: 1.8 },
      headStyles: { fillColor: [55, 65, 81] },
      margin: { left: 14, right: 14 },
    })

    doc.save(`cashbook_${reportDate()}.pdf`)
  }

  async function exportSelectedBankDetailPdf() {
    if (!editingAccountId) {
      setAccountMessage('Select an account with Edit first')
      return
    }

    const [{ default: jsPDF }, autoTableModule] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ])
    const autoTable = (autoTableModule as any).default || (autoTableModule as any).autoTable
    const doc = new jsPDF()

    doc.setFontSize(14)
    doc.text('Bank Detail', 14, 16)
    doc.setFontSize(9)
    doc.text(`Date: ${reportDate()}`, 14, 23)

    autoTable(doc, {
      startY: 30,
      body: [
        ['Bank Name', accountForm.bank_name || '-'],
        ['Account No', accountForm.account_no || '-'],
        ['Account Holder Name', accountForm.account_holder_name || '-'],
        ['Currency', accountForm.currency],
        ['SWIFT Code', accountForm.swift_code || '-'],
        ['Bank Address', accountForm.bank_address || '-'],
        ['Beneficiary Address', accountForm.beneficiary_address || '-'],
        ['Note', accountForm.bank_detail_note || '-'],
      ],
      theme: 'grid',
      styles: { fontSize: 9, cellPadding: 3 },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 55 },
        1: { cellWidth: 120 },
      },
      margin: { left: 14, right: 14 },
    })

    doc.save(`bank_detail_${accountForm.account_code || 'account'}_${reportDate()}.pdf`)
  }

  async function saveLedgerEntry(inOut: InOut, category: 'RECEIPT' | 'EXPENSE' | 'MANUAL') {
    const res = await fetch('/api/finance/cash-ledger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: account,
        tx_date: txDate,
        in_out: inOut,
        category,
        description,
        counterparty_name: counterpartyName,
        amount: Number(amount || 0),
        purpose_code: selectedPurpose?.code || null,
        purpose_group: selectedPurpose?.group || null,
        memo,
      }),
    })
    const json = await res.json()
    if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save entry')
  }

  async function saveTransferEntry() {
    const amounts = transferAmounts(amount, toAmount, fxRate, mode === 'FX')
    if (!amounts) throw new Error('Enter a positive FX rate or receiving amount.')

    const res = await fetch('/api/finance/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transfer_date: txDate,
        from_account_id: fromAccount,
        to_account_id: toAccount,
        mode,
        from_amount: amounts.debit,
        to_amount: amounts.credit,
        fx_rate: mode === 'FX' ? positiveAmount(fxRate) : null,
        description,
        memo,
      }),
    })
    const json = await res.json()
    if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save transfer')
  }

  async function onSave() {
    setMessage('')

    if (!description.trim()) {
      setMessage('Description is required')
      return
    }
    if (!positiveAmount(amount)) {
      setMessage('Amount must be greater than 0')
      return
    }

    if (mode === 'DEPOSIT' || mode === 'WITHDRAW' || mode === 'ADJUST') {
      if (!account) {
        setMessage('Account is required')
        return
      }
      if (!purposeCode) {
        setMessage('Purpose is required')
        return
      }
    } else {
      if (!fromAccount || !toAccount) {
        setMessage('From / To account is required')
        return
      }
      if (fromAccount === toAccount) {
        setMessage('From and To account must be different')
        return
      }
      if (!transferAmounts(amount, toAmount, fxRate, mode === 'FX')) {
        setMessage('Enter a positive FX rate or receiving amount.')
        return
      }
      if (mode === 'TRANSFER' && selectedFrom && selectedTo && selectedFrom.currency !== selectedTo.currency) {
        setMessage('Transfer requires same currency accounts. Use FX for different currencies.')
        return
      }
      if (mode === 'FX' && selectedFrom && selectedTo && selectedFrom.currency === selectedTo.currency) {
        setMessage('FX requires different currencies. Use Transfer for same currency accounts.')
        return
      }
    }

    setSaving(true)
    try {
      if (mode === 'DEPOSIT') await saveLedgerEntry('IN', 'RECEIPT')
      if (mode === 'WITHDRAW') await saveLedgerEntry('OUT', 'EXPENSE')
      if (mode === 'ADJUST') await saveLedgerEntry(adjustDirection, 'MANUAL')
      if (mode === 'TRANSFER' || mode === 'FX') await saveTransferEntry()

      resetForm()
      setMessage('Saved')
      await refreshAll()
    } catch (e: any) {
      setMessage(e?.message || 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  const isSingleAccountMode = mode === 'DEPOSIT' || mode === 'WITHDRAW' || mode === 'ADJUST'
  const actionLabel = {
    DEPOSIT: 'Deposit',
    WITHDRAW: 'Withdraw',
    TRANSFER: 'Transfer',
    FX: 'FX',
    ADJUST: 'Adjustment',
  }[mode]

  return (
    <div className="flex flex-col gap-4 p-4 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Cashbook</h1>
          <p className="mt-1 text-xs text-gray-500">One screen for deposits, withdrawals, transfers, FX, and adjustments.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className="rounded-md border border-gray-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500" value={excelLang} onChange={(e) => setExcelLang(e.target.value as OutputLang)}>
            <option value="ko">Excel Korean</option>
            <option value="en">Excel English</option>
            <option value="zh">Excel 中文简体</option>
          </select>
          <MenuExport>
            <label className="flex items-center gap-2 text-xs">
              Excel report date
              <input type="date" value={reportDay} onChange={e => setReportDay(e.target.value)} className={inputCls} />
            </label>
          </MenuExport>
          <MenuExport><button onClick={exportCashbookExcel} disabled={!canExport} className={compactBtn}>
            Excel
          </button></MenuExport>
          <MenuExport><button onClick={exportCashbookPdf} disabled={loading || !!loadError} className={compactBtn}>
            PDF
          </button></MenuExport>
          <button onClick={refreshAll} disabled={loading} className="rounded-md bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700">
            Refresh
          </button>
        </div>
      </div>

      {loadError && <div role="alert" className="text-red-600">{loadError}</div>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {totalsByCurrency.map((item) => (
          <div key={item.currency} className="rounded-lg border border-gray-200 bg-white p-3">
            <div className="text-xs text-gray-500">{item.currency} Balance</div>
            <div className="mt-1 text-xl font-bold">{fmtMoney(item.total)}</div>
          </div>
        ))}
      </div>

      <div className="order-4 space-y-3 rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Account Setup</h2>
          {unlinked.length > 0 && (
            <p className="mt-1 text-xs text-amber-700">{unlinked.length} unlinked bank accounts. Verify each account before linking or archiving.</p>
          )}
            <p className="mt-0.5 text-xs text-gray-500">Link a bank from Bank Accounts or register cash on hand.</p>
          </div>
          <div className="flex gap-2">
            {showAccountSetup ? (
              <button onClick={resetAccountForm} className={compactBtn}>
                New Account
              </button>
            ) : null}
            <button onClick={() => setShowAccountSetup((value) => !value)} className={compactBtn}>
              {showAccountSetup ? 'Hide Account Setup' : 'Show Account Setup'}
            </button>
          </div>
        </div>

        {showAccountSetup ? (
          <>
        {bankMode && (
          <div className="rounded-md bg-slate-50 p-3">
            <label className="mb-1 block text-xs font-medium" htmlFor="bank-source">Bank Accounts</label>
            {editing?.bank_account_id ? (
              <div className="text-xs">Linked to {editing.account_name}. Edit bank details in Bank Accounts.</div>
            ) : !canReadBanks ? (
              <p className="text-xs">Bank Accounts view permission is required to select an account.</p>
            ) : (
              <select id="bank-source" className={inputCls} value={accountForm.bank_account_id}
                onChange={event => selectBank(event.target.value)}>
                <option value="">Select an active bank account</option>
                {bankOptions.map(bank => (
                  <option key={bank.id} value={bank.id}>
                    {[bank.site_code, bank.currency, bank.bank_name, bank.account_name, bank.account_no_masked].filter(Boolean).join(' / ')}
                  </option>
                ))}
              </select>
            )}
            {bankError && <p role="alert" className="text-xs text-red-600">{bankError}</p>}
            {canReadBanks && !editing?.bank_account_id && !bankError && !bankOptions.length && (
              <p className="text-xs text-gray-600">No available bank accounts for this selection. Check the currency and existing links.</p>
            )}
            <p className="mt-2 text-xs text-gray-600">Opening follows Bank Accounts. For a different start balance, enter a date and the balance at the start of that day.</p>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-medium">Code</label>
            <input className={inputCls} readOnly={!!editingAccountId} value={accountForm.account_code} onChange={(e) => setAccountForm({ ...accountForm, account_code: e.target.value })} placeholder="Account code" />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium">Account Name</label>
            <input className={inputCls} readOnly={bankMode} value={accountForm.account_name} onChange={(e) => setAccountForm({ ...accountForm, account_name: e.target.value })} placeholder="Account name" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Type</label>
            <select className={inputCls} disabled={!!editingAccountId} value={accountForm.account_type} onChange={e => setAccountForm({ ...emptyAccountForm, account_type: e.target.value as 'CASH' | 'BANK' })}>
              <option value="BANK">BANK</option>
              <option value="CASH">CASH</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Currency</label>
            <select className={inputCls} disabled={bankMode} value={accountForm.currency} onChange={(e) => setAccountForm({ ...accountForm, currency: e.target.value as Currency })}>
              <option value="USD">USD</option>
              <option value="KRW">KRW</option>
              <option value="CNY">CNY</option>
              <option value="VND">VND</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Active</label>
            <select className={inputCls} disabled={bankMode} value={accountForm.is_active ? 'Y' : 'N'} onChange={(e) => setAccountForm({ ...accountForm, is_active: e.target.value === 'Y' })}>
              <option value="Y">Active</option>
              <option value="N">Inactive</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-medium">Bank Name</label>
            <input className={inputCls} readOnly={bankMode} value={accountForm.bank_name} onChange={(e) => setAccountForm({ ...accountForm, bank_name: e.target.value })} placeholder="Bank" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Account No</label>
            <input className={inputCls} readOnly={bankMode} value={accountForm.account_no} onChange={(e) => setAccountForm({ ...accountForm, account_no: e.target.value })} placeholder="Optional" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Opening</label>
            <input className={inputCls} readOnly={bankMode && !accountForm.opening_balance_date} value={accountForm.opening_balance} onChange={(e) => setAccountForm({ ...accountForm, opening_balance: e.target.value })} placeholder="0" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-medium">Opening Date (start of day)</label>
            <input type="date" className={inputCls} value={accountForm.opening_balance_date} onChange={e => {
              const date = e.target.value
              const bank = banks.find(row => row.id === accountForm.bank_account_id)
              setAccountForm({ ...accountForm, opening_balance_date: date,
                opening_balance: !date && bank ? String(bank.opening_balance ?? 0) : accountForm.opening_balance })
            }} />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium">Remarks</label>
            <input className={inputCls} value={accountForm.remarks} onChange={(e) => setAccountForm({ ...accountForm, remarks: e.target.value })} placeholder="Optional" />
          </div>
          <div className="flex items-end">
          <button type="button" onClick={() => setShowBankDetail((value) => !value)} className={compactBtn}>
              {showBankDetail ? 'Hide Bank Detail' : 'Bank Detail'}
            </button>
          </div>
        </div>

        {showBankDetail ? (
          <div className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Buyer Remittance Detail</div>
                <div className="text-xs text-gray-500">Fill this only when the detail is needed for buyers or payment instructions.</div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium">Holder Name</label>
                <input className={inputCls} readOnly={bankMode} value={accountForm.account_holder_name} onChange={(e) => setAccountForm({ ...accountForm, account_holder_name: e.target.value })} placeholder="Beneficiary" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">SWIFT Code</label>
                <input className={inputCls} readOnly={bankMode} value={accountForm.swift_code} onChange={(e) => setAccountForm({ ...accountForm, swift_code: e.target.value })} placeholder="SWIFT/BIC" />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium">Bank Address</label>
                <input className={inputCls} value={accountForm.bank_address} onChange={(e) => setAccountForm({ ...accountForm, bank_address: e.target.value })} placeholder="Bank address for remittance" />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium">Beneficiary Address</label>
                <input className={inputCls} value={accountForm.beneficiary_address} onChange={(e) => setAccountForm({ ...accountForm, beneficiary_address: e.target.value })} placeholder="Beneficiary address" />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium">Bank Detail Note</label>
                <input className={inputCls} value={accountForm.bank_detail_note} onChange={(e) => setAccountForm({ ...accountForm, bank_detail_note: e.target.value })} placeholder="Extra remittance instructions" />
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-7">
          <div className="rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs text-gray-600 md:col-span-4">
            {bankMode ? 'One Cashbook link per bank account. Archive unused accounts with no transactions and zero balance.' : 'Register cash on hand for an office or factory.'}
          </div>
          <button onClick={resetAccountForm} className={compactBtn}>
            Reset
          </button>
          <MenuExport><button onClick={exportSelectedBankDetailPdf} className={compactBtn}>
            Bank PDF
          </button></MenuExport>
          <button onClick={saveAccount} disabled={savingAccount || (bankMode && !linked)} className="rounded-md bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700 disabled:opacity-50">
            {savingAccount ? 'Saving...' : bankMode && !editing?.bank_account_id ? 'Link Bank' : editingAccountId ? 'Update Account' : 'Save Account'}
          </button>
        </div>

        {accountMessage ? <div className="text-xs text-red-600">{accountMessage}</div> : null}
        {archived.length > 0 && (
          <button className={compactBtn} onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'Hide' : 'Show'} archived banks ({archived.length})
          </button>
        )}

        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="min-w-full text-xs">
            <thead className="bg-gray-50">
              <tr className="border-b text-left">
                <th className="px-2.5 py-2">Code</th>
                <th className="px-2.5 py-2">Name</th>
                <th className="px-2.5 py-2">Type</th>
                <th className="px-2.5 py-2">Currency</th>
                <th className="px-2.5 py-2">Bank / Account No</th>
                <th className="px-2.5 py-2 text-right">Current</th>
                <th className="px-2.5 py-2 text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {activeAccounts.length === 0 && !showArchived ? (
                <tr><td className="px-2.5 py-4 text-center text-gray-500" colSpan={7}>No active accounts</td></tr>
              ) : (showArchived ? [...activeAccounts, ...archived] : activeAccounts).map((row) => {
                const id = accountId(row)
                return (
                  <tr key={id} className="border-b">
                    <td className="px-2.5 py-2 font-semibold">{row.account_code}</td>
                    <td className="px-2.5 py-2">{row.account_name}</td>
                    <td className="px-2.5 py-2">{row.account_type}
                      {row.account_type === 'BANK' && <div className="text-[11px] text-gray-500">
                        {row.is_active === false ? 'Archived' : row.bank_account_id ? 'Linked' : 'Unlinked'}
                      </div>}
                    </td>
                    <td className="px-2.5 py-2">{row.currency}</td>
                    <td className="px-2.5 py-2">
                      <div>{row.bank_name || '-'}</div>
                      <div className="text-[11px] text-gray-500">{row.account_no || '-'}</div>
                    </td>
                    <td className="px-2.5 py-2 text-right">{row.is_active === false ? '—' : fmtMoney(row.current_balance)}</td>
                    <td className="px-2.5 py-2 text-center">
                      <div className="inline-flex gap-2">
                        {row.is_active !== false && (
                          <button className="rounded-md border px-2 py-1 text-xs hover:bg-gray-50" onClick={() => editAccount(row)}>
                            {row.account_type === 'BANK' && !row.bank_account_id ? 'Link' : 'Edit'}
                          </button>
                        )}
                        {row.account_type === 'BANK' ? (
                          <button className={compactBtn} disabled={savingAccount} onClick={() => changeArchive(row)}>
                            {row.is_active === false ? 'Restore' : 'Archive'}
                          </button>
                        ) : (
                          <button className="rounded-md border border-red-300 px-2 py-1 text-xs text-red-600 hover:bg-red-50" onClick={() => deleteAccount(id)}>
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
          </>
        ) : null}
      </div>

      <div className="order-2 space-y-3 rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Quick Entry</h2>
          <div className="grid grid-cols-5 gap-1 rounded-md bg-gray-100 p-1 text-xs">
            {(['WITHDRAW', 'DEPOSIT', 'TRANSFER', 'FX', 'ADJUST'] as EntryMode[]).map((item) => (
              <button
                key={item}
                onClick={() => {
                  if (item !== mode) {
                    setFxRate('')
                    setToAmount('')
                  }
                  setMode(item)
                }}
                className={`rounded px-2 py-1 ${mode === item ? 'bg-white font-semibold text-blue-700 shadow-sm' : 'text-gray-600 hover:bg-white/70'}`}
              >
                {item === 'DEPOSIT' ? 'Deposit' : item === 'WITHDRAW' ? 'Withdraw' : item === 'ADJUST' ? 'Adjust' : item}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Date</label>
            <input type="date" className={inputCls} value={txDate} onChange={(e) => setTxDate(e.target.value)} />
          </div>

          {isSingleAccountMode ? (
            <>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-medium">Account</label>
                <select className={inputCls} value={account} onChange={(e) => setAccount(e.target.value)}>
                  <option value="">Select Account</option>
                  {activeAccounts.map((item) => (
                    <option key={accountId(item)} value={accountId(item)}>
                      {item.account_code} / {item.account_name} / {item.currency}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Type</label>
                {mode === 'ADJUST' ? (
                  <select className={inputCls} value={adjustDirection} onChange={(e) => setAdjustDirection(e.target.value as InOut)}>
                    <option value="IN">Increase</option>
                    <option value="OUT">Decrease</option>
                  </select>
                ) : (
                  <div className={`${inputCls} bg-gray-50`}>{actionLabel}</div>
                )}
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium">From Account</label>
                <select className={inputCls} value={fromAccount} onChange={(e) => { setFromAccount(e.target.value); setFxRate(''); setToAmount('') }}>
                  <option value="">Select From</option>
                  {activeAccounts.map((item) => (
                    <option key={accountId(item)} value={accountId(item)}>
                      {item.account_code} / {item.currency}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">To Account</label>
                <select className={inputCls} value={toAccount} onChange={(e) => { setToAccount(e.target.value); setFxRate(''); setToAmount('') }}>
                  <option value="">Select To</option>
                  {activeAccounts.map((item) => (
                    <option key={accountId(item)} value={accountId(item)}>
                      {item.account_code} / {item.currency}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Type</label>
                <div className={`${inputCls} bg-gray-50`}>{actionLabel}</div>
              </div>
            </>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium">{mode === 'FX' ? 'From Amount' : 'Amount'}</label>
            <input
              className={inputCls}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value)
                if (!fxRate) setToAmount('')
              }}
              placeholder="0"
            />
          </div>
          {isSingleAccountMode ? (
            <div>
              <label className="mb-1 block text-xs font-medium">Purpose</label>
              <select className={inputCls} value={purposeCode} onChange={(e) => setPurposeCode(e.target.value)}>
                <option value="">Select Purpose</option>
                {purposeOptions.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label} / {item.group}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-medium">To Amount</label>
              <input
                className={inputCls}
                value={mode === 'FX' && fxRate ? transferAmounts(amount, '', fxRate, true)?.credit ?? '' : toAmount}
                onChange={(e) => { setToAmount(e.target.value); setFxRate('') }}
                placeholder={mode === 'FX' ? 'Enter amount or FX rate' : 'same as amount'}
                disabled={mode !== 'FX'}
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium">From Currency</label>
            <div className={`${inputCls} bg-gray-50`}>{isSingleAccountMode ? selectedAccount?.currency || '-' : selectedFrom?.currency || '-'}</div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">{mode === 'FX' ? 'FX Rate' : 'To Currency'}</label>
            {mode === 'FX' ? (
              <input
                className={inputCls}
                value={fxRate}
                onChange={(e) => {
                  setFxRate(e.target.value)
                  setToAmount('')
                }}
                placeholder="0.000000"
              />
            ) : (
              <div className={`${inputCls} bg-gray-50`}>{isSingleAccountMode ? selectedAccount?.currency || '-' : selectedTo?.currency || '-'}</div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium">Description</label>
            <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Business reason or transaction name" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Counterparty</label>
            <input className={inputCls} value={counterpartyName} onChange={(e) => setCounterpartyName(e.target.value)} placeholder="Optional" disabled={!isSingleAccountMode} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Memo</label>
            <input className={inputCls} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Optional" />
          </div>
        </div>

        <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-4">
          <div className="rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs text-gray-600 md:col-span-2">
            {mode === 'DEPOSIT' && 'Use for money received into one cash or bank account.'}
            {mode === 'WITHDRAW' && 'Use for expenses or cash leaving one cash or bank account.'}
            {mode === 'TRANSFER' && 'Use for movement between accounts with the same currency.'}
            {mode === 'FX' && 'Enter the FX rate (to currency per 1 from currency) or the receiving amount. The last edited field takes priority.'}
            {mode === 'ADJUST' && 'Use for opening corrections or manual balance adjustments.'}
          </div>
          <button onClick={resetForm} className={compactBtn}>
            Reset
          </button>
          <button onClick={onSave} disabled={saving || loading || !!loadError} className="rounded-md bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>

        {message ? <div className="text-xs text-red-600">{message}</div> : null}
      </div>

      <div className="order-3 space-y-3 rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold">Recent Cashbook Lines</h2>
          <div className="grid w-full max-w-4xl grid-cols-1 gap-2 md:grid-cols-4">
            <select className={inputCls} value={filterAccount} onChange={(e) => setFilterAccount(e.target.value)}>
              <option value="">All Accounts</option>
              {activeAccounts.map((item) => (
                <option key={accountId(item)} value={accountId(item)}>
                  {item.account_code}
                </option>
              ))}
            </select>
            <select className={inputCls} value={filterCurrency} onChange={(e) => setFilterCurrency(e.target.value)}>
              <option value="">All Currencies</option>
              <option value="USD">USD</option>
              <option value="KRW">KRW</option>
              <option value="CNY">CNY</option>
              <option value="VND">VND</option>
            </select>
            <select className={inputCls} value={filterPurpose} onChange={(e) => setFilterPurpose(e.target.value)}>
              <option value="">All Purposes</option>
              {purposeOptions.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
            <input className={inputCls} value={filterQ} onChange={(e) => setFilterQ(e.target.value)} placeholder="Search" />
          </div>
        </div>
        <div className="flex gap-2">
          <button className={compactBtn} onClick={resetFilters}>
            Reset
          </button>
          <button className="rounded-md bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700" onClick={() => {
            setFilters({ account: filterAccount, currency: filterCurrency, purpose: filterPurpose, query: filterQ })
            setPage(0)
          }}>
            Apply
          </button>
          <span className="ml-auto self-center text-xs">{visibleRows.length.toLocaleString()} transactions</span>
          {visibleRows.length > pageSize && (
            <div className="flex items-center gap-2 text-xs">
              <button className={compactBtn} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              {page + 1} / {Math.ceil(visibleRows.length / pageSize)}
              <button className={compactBtn} disabled={(page + 1) * pageSize >= visibleRows.length} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="min-w-full text-xs">
            <thead className="bg-gray-50">
              <tr className="border-b text-left">
                <th className="px-2.5 py-2">Date</th>
                <th className="px-2.5 py-2">Account</th>
                <th className="px-2.5 py-2">In/Out</th>
                <th className="px-2.5 py-2">Category</th>
                <th className="px-2.5 py-2">Purpose</th>
                <th className="px-2.5 py-2">Description</th>
                <th className="px-2.5 py-2">Counterparty</th>
                <th className="px-2.5 py-2 text-right">Amount</th>
                <th className="px-2.5 py-2">Currency</th>
                <th className="px-2.5 py-2 text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {loadError ? (
                <tr><td className="p-4 text-center text-red-600" colSpan={10}>Refresh to retry.</td></tr>
              ) : loading ? (
                <tr><td className="px-2.5 py-4 text-center text-gray-500" colSpan={10}>Loading...</td></tr>
              ) : visibleRows.length === 0 ? (
                <tr><td className="px-2.5 py-4 text-center text-gray-500" colSpan={10}>No data</td></tr>
              ) : visibleRows.slice(page * pageSize, (page + 1) * pageSize).map((row) => (
                <tr key={row.id} className="border-b">
                  <td className="px-2.5 py-2">{row.tx_date}</td>
                  <td className="px-2.5 py-2">{row.account_code}<div className="text-[11px] text-gray-500">{row.account_name}</div></td>
                  <td className={`px-2.5 py-2 font-semibold ${row.in_out === 'IN' ? 'text-blue-600' : 'text-red-600'}`}>{row.in_out}</td>
                  <td className="px-2.5 py-2">{row.category}</td>
                  <td className="px-2.5 py-2">
                    {purposeLabel(row.purpose_code) || '-'}
                    {row.purpose_group ? <div className="text-[11px] text-gray-500">{row.purpose_group}</div> : null}
                  </td>
                  <td className="px-2.5 py-2">{row.description}</td>
                  <td className="px-2.5 py-2">{row.counterparty_name || '-'}</td>
                  <td className="px-2.5 py-2 text-right">{fmtMoney(row.amount)}</td>
                  <td className="px-2.5 py-2">{row.currency}</td>
                  <td className="px-2.5 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => deleteLedgerRow(row)}
                      disabled={deletingRowId === row.id}
                      className="rounded-md border border-red-200 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {deletingRowId === row.id ? 'Deleting...' : 'Delete'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
