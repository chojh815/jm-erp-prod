import {
  fields,
  menuKeys,
  menuDefaults,
  resolveMenus,
} from "../config/menuAccess";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  type PermissionKey,
} from "@/config/permissions";

function uniq(arr: string[]) {
  return Array.from(new Set(arr));
}

/** row에서 permission key를 여러 후보 컬럼명으로 추출 */
function pickPermKey(row: any): string | null {
  const candidates = [
    "perm_key",
    "permission_key",
    "permission",
    "perm",
    "key",
    "permKey",
    "permissionKey",
  ];
  for (const k of candidates) {
    const v = row?.[k];
    if (v !== null && v !== undefined && String(v).trim() !== "")
      return String(v);
  }
  return null;
}

/** row에서 allowed(또는 grant/revoke) boolean 추출 */
function pickAllowed(row: any): boolean | null {
  const candidates = ["allowed", "is_allowed", "grant", "enabled", "value"];
  for (const k of candidates) {
    const v = row?.[k];
    if (v === true) return true;
    if (v === false) return false;
    if (v === "true") return true;
    if (v === "false") return false;
  }
  return null;
}

/**
 * ✅ role 문자열 정규화
 * - admin은 전체 권한 예외로 유지
 * - 그 외 role은 개별 override → role 권한 → deny 순서로 계산
 */
export function normalizeRole(
  input: any,
): "admin" | "owner" | "manager" | "staff" | "viewer" {
  const r = String(input || "")
    .trim()
    .toLowerCase();

  if (
    r === "admin" ||
    r === "owner" ||
    r === "manager" ||
    r === "staff" ||
    r === "viewer"
  )
    return r;
  return "viewer";
}

/**
 * ✅ (핵심) DB role_permissions 반영용: v_role_permission_codes에서 role_code별 permission_code 로드
 * - 우리가 DB에서 확인한 뷰 컬럼: role_code, permission_code, category, name
 * - 이 뷰는 role_permissions(role_id, permission_id) 조인을 반영하므로 dashboard.performance 포함됨
 */
async function loadRolePermCodesFromView(roleCode: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("v_role_permission_codes")
    .select("permission_code")
    .eq("role_code", roleCode);

  if (error) {
    if (["42P01", "PGRST205"].includes(error.code)) return [];
    throw new Error("역할 권한을 불러오지 못했습니다.");
  }
  return (data || [])
    .map((r: any) => r?.permission_code)
    .filter(
      (v: any) => v !== null && v !== undefined && String(v).trim() !== "",
    )
    .map((v: any) => String(v));
}

/**
 * ✅ (레거시 호환) user_permission_grants / user_permission_revokes 로드
 * - 테이블/컬럼 없으면 빈 배열로 처리
 */
async function loadLegacyPermRows(
  table: "user_permission_grants" | "user_permission_revokes",
  userId: string,
) {
  const first = await supabaseAdmin
    .from(table)
    .select("perm_key")
    .eq("user_id", userId);
  if (!first.error) {
    return (first.data || [])
      .map((r: any) => r?.perm_key)
      .filter(
        (v: any) => v !== null && v !== undefined && String(v).trim() !== "",
      )
      .map((v: any) => String(v));
  }

  const second = await supabaseAdmin
    .from(table)
    .select("*")
    .eq("user_id", userId);
  if (second.error) {
    if (["42P01", "PGRST205"].includes(second.error.code)) return [];
    throw new Error("권한 정보를 불러오지 못했습니다.");
  }

  return (second.data || [])
    .map((r: any) => pickPermKey(r))
    .filter(Boolean) as string[];
}

/**
 * ✅ 역할 권한 로드(레거시): role_permission_defaults
 * - 너 DB는 id 기반 role_permissions가 “진짜 권한”이라서, defaults는 보조/호환용으로만 유지
 */
async function loadRoleDefaults(role: string) {
  const first = await supabaseAdmin
    .from("role_permission_defaults")
    .select("perm_key, allowed")
    .eq("role", role);

  if (!first.error) {
    return ((first.data || []) as any[])
      .map((r) => ({
        perm_key: r?.perm_key ? String(r.perm_key) : "",
        allowed: Boolean(r?.allowed),
      }))
      .filter((r) => r.perm_key);
  }

  const second = await supabaseAdmin
    .from("role_permission_defaults")
    .select("*")
    .eq("role", role);
  if (second.error) {
    if (["42P01", "PGRST205"].includes(second.error.code)) return [];
    throw new Error("권한 정보를 불러오지 못했습니다.");
  }

  return ((second.data || []) as any[])
    .map((r) => {
      const perm_key = pickPermKey(r);
      const allowed = pickAllowed(r);
      return perm_key && allowed !== null ? { perm_key, allowed } : null;
    })
    .filter(Boolean) as Array<{ perm_key: string; allowed: boolean }>;
}

/**
 * ✅ 개인 권한 override 로드: user_permission_overrides (user_id, perm_key, allowed)
 * - 없으면 [] 반환
 */
async function loadUserOverrides(userId: string) {
  const first = await supabaseAdmin
    .from("user_permission_overrides")
    .select("perm_key, allowed")
    .eq("user_id", userId);

  if (!first.error) {
    return ((first.data || []) as any[])
      .map((r) => ({
        perm_key: r?.perm_key ? String(r.perm_key) : "",
        allowed: Boolean(r?.allowed),
      }))
      .filter((r) => r.perm_key);
  }

  const second = await supabaseAdmin
    .from("user_permission_overrides")
    .select("*")
    .eq("user_id", userId);
  if (second.error) {
    throw new Error("권한 정보를 불러오지 못했습니다.");
  }

  return ((second.data || []) as any[])
    .map((r) => {
      const perm_key = pickPermKey(r);
      const allowed = pickAllowed(r);
      return perm_key && allowed !== null ? { perm_key, allowed } : null;
    })
    .filter(Boolean) as Array<{ perm_key: string; allowed: boolean }>;
}

/**
 * ✅ 최종 권한 계산
 * 우선순위:
 *  - admin: 항상 전체 허용
 *  - non-admin: user_permission_overrides → role 권한 → deny
 *  - legacy grants/revokes는 기존 데이터 호환용
 */
export async function getEffectivePermissions(
  userId: string | null,
  role: string,
) {
  if (role === "admin") {
    return {
      defaults: [...menuKeys],
      permissions: [...PERMISSIONS, ...menuKeys].map(String),
      overrides: {
        role_defaults_used: false,
        role_defaults: [],
        role_permissions_used: false,
        role_permissions: [...PERMISSIONS].map(String),
        user_overrides: [],
        grants: [],
        revokes: [],
      },
    };
  }

  // A) 가장 먼저: DB role_permissions 반영(뷰)
  const [
    rolePermsFromView,
    roleRows,
    userOverrides,
    legacyGrants,
    legacyRevokes,
  ] = await Promise.all([
    loadRolePermCodesFromView(role),
    loadRoleDefaults(role),
    userId ? loadUserOverrides(userId) : [],
    userId ? loadLegacyPermRows("user_permission_grants", userId) : [],
    userId ? loadLegacyPermRows("user_permission_revokes", userId) : [],
  ]);

  // B) 레거시 기본(있으면 적용): role_permission_defaults

  // C) defaults가 비면 코드 상수 fallback
  const baseFromConst = (ROLE_DEFAULT_PERMISSIONS[role] ||
    ROLE_DEFAULT_PERMISSIONS["viewer"] ||
    []) as PermissionKey[];

  const baseSet = new Set<string>();

  // A) 뷰에서 온 권한(= role_permissions 기반) 먼저 반영
  for (const k of rolePermsFromView) baseSet.add(String(k));

  // B) 레거시 defaults(perm_key/allowed) 추가 반영(있으면)
  if (roleRows.some((row) => !menuKeys.has(row.perm_key))) {
    for (const r of roleRows) {
      if (r.allowed) baseSet.add(String(r.perm_key));
      else baseSet.delete(String(r.perm_key));
    }
  } else if (rolePermsFromView.length === 0) {
    // 뷰도 비고 defaults도 비면 최후 상수 fallback
    for (const k of baseFromConst as any) baseSet.add(String(k));
  }

  // C) 개인 override

  const userGrantList: string[] = [];
  const userRevokeList: string[] = [];
  for (const o of userOverrides) {
    if (o.allowed) {
      baseSet.add(String(o.perm_key));
      userGrantList.push(String(o.perm_key));
    } else {
      baseSet.delete(String(o.perm_key));
      userRevokeList.push(String(o.perm_key));
    }
  }

  // D) 레거시 grants/revokes
  for (const g of legacyGrants) baseSet.add(String(g));
  for (const r of legacyRevokes) baseSet.delete(String(r));

  const inherited = new Set(menuDefaults(baseSet));
  const personal = new Set([
    ...userGrantList,
    ...userRevokeList,
    ...legacyGrants,
    ...legacyRevokes,
  ]);
  for (const row of roleRows) {
    const field = fields.find((f) => f.code === row.perm_key);
    if (!field || field.from.some((k) => personal.has(k))) continue;
    if (row.allowed) inherited.add(row.perm_key);
    else inherited.delete(row.perm_key);
  }
  const defaults = Array.from(inherited);
  const changes = new Map<string, boolean>();
  for (const o of userOverrides)
    if (menuKeys.has(o.perm_key)) changes.set(o.perm_key, o.allowed);
  for (const code of menuKeys) baseSet.delete(code);
  const granted = resolveMenus(new Set(defaults), changes);

  // Project split menu decisions for handlers that still consume their original operation keys.
  const mirrors: Record<string, string> = {
    "production_batches.view": "menu.batches.view",
    "po.create": "menu.createPo.view",
    "po.edit": "menu.createPo.edit",
    "po.delete": "menu.createPo.delete",
    "po.view": "menu.orders.view",
    "shipment.view": "menu.shipments.view",
    "invoice.view": "menu.invoices.view",
    "proforma.delete": "menu.proforma.delete",
  };
  for (const a of ["view", "create", "edit", "delete"])
    mirrors["dev.sample_requests." + a] = "menu.samples." + a;
  for (const [legacy, scoped] of Object.entries(mirrors)) {
    if (granted.has(scoped)) baseSet.add(legacy);
    else baseSet.delete(legacy);
  }
  return {
    defaults,
    permissions: [...baseSet, ...granted],
    overrides: {
      // role_defaults_used는 “defaults 테이블을 사용했는지” 의미로 유지
      role_defaults_used: roleRows.length > 0,
      role_defaults: roleRows,
      // DB 기반 role_permissions(뷰)
      role_permissions_used: rolePermsFromView.length > 0,
      role_permissions: rolePermsFromView,
      user_overrides: userOverrides,
      grants: uniq([...userGrantList, ...legacyGrants]),
      revokes: uniq([...userRevokeList, ...legacyRevokes]),
    },
  };
}
