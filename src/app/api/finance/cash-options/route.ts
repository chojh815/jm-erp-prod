import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
export const dynamic = "force-dynamic";
export async function GET() {
  const { data, error } = await supabaseAdmin
    .from("cash_accounts")
    .select("id,account_code,account_name,currency,account_type,is_active")
    .eq("is_active", true)
    .eq("is_deleted", false)
    .order("account_name");
  if (error)
    return NextResponse.json(
      { ok: false, error: "계좌 선택 목록을 불러오지 못했습니다." },
      { status: 500 },
    );
  return NextResponse.json(
    { ok: true, success: true, rows: data, items: data },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
