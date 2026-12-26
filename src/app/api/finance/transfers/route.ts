import { NextRequest, NextResponse } from 'next/server'
import { positiveAmount, transferAmounts } from '@/lib/cashbook'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

type TransferRow = {
  id: string
  transfer_date: string
  from_account_id: string
  to_account_id: string
  from_amount: number
  to_amount: number
  from_currency: string
  to_currency: string
  fx_rate: number | null
  description: string | null
  memo: string | null
  out_tx_id: string | null
  in_tx_id: string | null
  is_deleted: boolean
  created_at: string
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url)
    const from = url.searchParams.get('from')
    const to = url.searchParams.get('to')
    const q = url.searchParams.get('q')?.trim()

    let query = supabaseAdmin
      .from('cash_transfers')
      .select(`
        id,
        transfer_date,
        from_account_id,
        to_account_id,
        from_amount,
        to_amount,
        from_currency,
        to_currency,
        fx_rate,
        description,
        memo,
        out_tx_id,
        in_tx_id,
        is_deleted,
        created_at,
        from_account:cash_accounts!cash_transfers_from_account_id_fkey(id, account_code, account_name, currency),
        to_account:cash_accounts!cash_transfers_to_account_id_fkey(id, account_code, account_name, currency)
      `)
      .eq('is_deleted', false)
      .order('transfer_date', { ascending: false })
      .order('created_at', { ascending: false })

    if (from) query = query.gte('transfer_date', from)
    if (to) query = query.lte('transfer_date', to)

    const { data, error } = await query
    if (error) throw error

    let rows = (data || []) as any[]

    if (q) {
      const qq = q.toLowerCase()
      rows = rows.filter((row) => {
        const haystack = [
          row.description,
          row.memo,
          row.from_account?.account_code,
          row.from_account?.account_name,
          row.to_account?.account_code,
          row.to_account?.account_name,
          row.from_currency,
          row.to_currency,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return haystack.includes(qq)
      })
    }

    return NextResponse.json({ ok: true, items: rows })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to load transfers' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const {
      transfer_date,
      from_account_id,
      to_account_id,
      from_amount,
      to_amount,
      description,
      memo,
      created_by,
      created_by_email,
    } = body || {}

    const invalid = (error: string) => NextResponse.json({ ok: false, error }, { status: 400 })
    if (!from_account_id || !to_account_id || from_account_id === to_account_id) {
      return invalid('Select two different accounts.')
    }
    const { data: accounts, error: accountError } = await supabaseAdmin
      .from('cash_accounts')
      .select('id, currency')
      .in('id', [from_account_id, to_account_id])
      .eq('is_deleted', false)
      .eq('is_active', true)
    if (accountError) throw accountError
    const source = accounts?.find(row => row.id === from_account_id)
    const target = accounts?.find(row => row.id === to_account_id)
    if (!source || !target) return invalid('Select two active accounts.')
    const fx = source.currency !== target.currency
    if (body.mode && body.mode !== (fx ? 'FX' : 'TRANSFER')) return invalid('Check the account currencies.')
    const amounts = transferAmounts(from_amount, to_amount, body.fx_rate, fx)
    if (!amounts) return invalid('Enter a positive amount and, for FX, a positive exchange rate or receiving amount.')
    if (!fx && positiveAmount(to_amount) !== amounts.credit) {
      return invalid('Same-currency transfers require equal amounts.')
    }

    const { data, error } = await supabaseAdmin.rpc('create_cash_transfer', {
      p_transfer_date: transfer_date,
      p_from_account_id: from_account_id,
      p_to_account_id: to_account_id,
      p_from_amount: amounts.debit,
      p_to_amount: amounts.credit,
      p_description: description ?? null,
      p_memo: memo ?? null,
      p_created_by: created_by ?? null,
      p_created_by_email: created_by_email ?? null,
    })

    if (error) throw error

    return NextResponse.json({ ok: true, id: data })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to create transfer' }, { status: 500 })
  }
}
