import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { ApiIdentityError, getApiIdentity } from "@/lib/apiIdentity";

const DEFAULT_RATE = 6.8;

function monthStart(value?: string | null) {
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}$/.test(raw)) return `${raw}-01`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw.slice(0, 7)}-01`;
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function missingTable(error: any) {
  return error?.code === "42P01" || /does not exist|schema cache/i.test(String(error?.message ?? ""));
}

export async function GET(req: NextRequest) {
  const month = monthStart(req.nextUrl.searchParams.get("month"));
  const { data, error } = await supabaseAdmin
    .from("expected_margin_fx_rates")
    .select("*")
    .lte("effective_month", month)
    .order("effective_month", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error && !missingTable(error)) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
  const [{ data: basis, error: basisError }, actor] = await Promise.all([
    supabaseAdmin.rpc("resolve_planned_po_fx", { p_order_date: month }),
    getApiIdentity().catch(() => null),
  ]);
  if (basisError) return NextResponse.json({ success: false, error: basisError.message }, { status: 500 });
  return NextResponse.json({
    success: true,
    can_manage: actor?.role === "admin",
    basis,
    vnd_per_usd: basis?.VND?.rate ?? null,
    row: data ?? null,
    effective_month: month,
    cny_per_usd: Number(data?.cny_per_usd ?? DEFAULT_RATE),
    is_default: !data,
  });
}

export async function PUT(req: NextRequest) {
  let actor;
  try {
    actor = await getApiIdentity();
  } catch (error) {
    return NextResponse.json({ success: false, error: "Sign in to manage planned FX." },
      { status: error instanceof ApiIdentityError ? error.status : 500 });
  }
  if (actor.role !== "admin") {
    return NextResponse.json({ success: false, error: "Admin permission is required." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  if (body?.po_header_id) {
    const currency = String(body.currency ?? "");
    const rate = Number(body.rate);
    const reason = String(body.reason ?? "").trim();
    if (!["CNY", "VND"].includes(currency) || !Number.isFinite(rate) || rate <= 0 ||
        rate < 0.000001 || reason.length < 1 || reason.length > 500) {
      return NextResponse.json({ success: false, error: "Enter a currency, positive rate and a reason." }, { status: 400 });
    }
    const { data, error } = await supabaseAdmin.rpc("override_planned_po_fx", {
      p_po_id: body.po_header_id, p_currency: currency, p_rate: rate, p_reason: reason, p_actor: actor.user.id,
    });
    return error
      ? NextResponse.json({ success: false, error: error.message }, { status: error.code === "P0002" ? 404 : error.code === "22023" ? 400 : 500 })
      : NextResponse.json({ success: true, basis: data });
  }
  const month = monthStart(body?.effective_month);
  const rate = Number(body?.cny_per_usd);
  if (!Number.isFinite(rate) || rate <= 0) {
    return NextResponse.json({ success: false, error: "CNY per USD must be greater than 0" }, { status: 400 });
  }
  const vnd = body.vnd_per_usd == null || body.vnd_per_usd === "" ? null : Number(body.vnd_per_usd);
  if (vnd !== null && (!Number.isFinite(vnd) || vnd <= 0)) {
    return NextResponse.json({ success: false, error: "VND per USD must be greater than 0" }, { status: 400 });
  }
  const now = new Date().toISOString();
  const row = {
    effective_month: month,
    cny_per_usd: rate,
    ...(Object.hasOwn(body, "vnd_per_usd") ? { vnd_per_usd: vnd } : {}),
    note: body?.note ? String(body.note) : null,
    updated_at: now,
    updated_by: actor.user.id,
    updated_by_email: actor.user.email,
  };
  const { data, error } = await supabaseAdmin
    .from("expected_margin_fx_rates")
    .upsert(row, { onConflict: "effective_month" })
    .select("*")
    .single();
  if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, row: data });
}
