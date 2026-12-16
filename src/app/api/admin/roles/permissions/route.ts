import { getApiIdentity } from "@/lib/apiIdentity";
import { menuKeys } from "@/config/menuAccess";
import { getEffectivePermissions } from "@/lib/effectiveAccess";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * GET  /api/admin/roles/permissions?role=admin
 * POST /api/admin/roles/permissions
 */

function ok(data: any = {}) {
  return NextResponse.json({ success: true, ...data });
}

function bad(message: string, status = 400) {
  return NextResponse.json({ success: false, error: message }, { status });
}

/**
 * GET: role의 allowed permission 목록 반환
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const role = searchParams.get("role");

  if (!role) {
    return bad("role is required");
  }

  const access = await getEffectivePermissions(null, role);
  return ok({ role, permissions: access.defaults });
}
export async function POST(req: NextRequest) {
  const actor = await getApiIdentity().catch(() => null);
  if (actor?.role !== "admin") return bad("관리자만 변경할 수 있습니다.", 403);
  const { role, changes } = await req.json();
  if (
    !["manager", "staff", "viewer"].includes(role) ||
    !changes ||
    typeof changes !== "object"
  )
    return bad("역할을 확인해 주세요.");
  const entries = Object.entries(changes);
  if (
    !entries.length ||
    entries.some(
      ([k, v]) =>
        !menuKeys.has(k) || k === "menu.admin.view" || typeof v !== "boolean",
    )
  )
    return bad("메뉴 설정을 확인해 주세요.");
  const rows = entries.map(([perm_key, allowed]) => ({
    role,
    perm_key,
    allowed,
  }));
  const { error } = await supabaseAdmin
    .from("role_permission_defaults")
    .upsert(rows, { onConflict: "role,perm_key" });
  if (error) return bad(error.message, 500);
  return ok({
    role,
    permissions: (await getEffectivePermissions(null, role)).defaults,
  });
}
