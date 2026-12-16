// src/lib/api-guard.ts
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {getEffectivePermissions,normalizeRole} from "./effectiveAccess";

function bad(message: string, status = 403) {
  return NextResponse.json({ ok: false, error: message }, { status });
}
function uniq(arr: string[]) {
  return Array.from(new Set(arr));
}

/** ✅ Route Handler / Server Action 용 SSR client */
function createSupabaseRouteClient() {
  const cookieStore = cookies();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anon) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }

  return createServerClient(url, anon, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options);
        });
      },
    },
  });
}

async function getSessionUser() {
  const supabase = createSupabaseRouteClient();
  const { data, error } = await supabase.auth.getUser();
  if (error) return { user: null, error: error.message };
  return { user: data.user || null, error: null };
}

async function getProfile(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_profiles")
    .select("user_id,email,name,role,is_active")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data;
}

/**
 * ✅ 기존 방식 유지: role 기반 접근 제어
 * 사용 예: const guard = await assertApiRole(["admin"]); if (guard) return guard;
 */
export async function assertApiRole(allowedRoles: string[]) {
  const { user, error } = await getSessionUser();
  if (error) return bad(error, 401);
  if (!user) return bad("Not authenticated", 401);

  const prof = await getProfile(user.id);
  if (!prof?.user_id) return bad("Profile not found", 404);
  if (prof.is_active === false) return bad("Inactive user", 403);

  const role = (prof.role || "viewer").toString();
  if (!allowedRoles.includes(role)) return bad("Forbidden", 403);

  return null;
}

/**
 * ✅ 권한 기반 접근 제어 (정석 A안)
 * 사용 예:
 *   const guard = await assertApiPermission(["po.delete"]);
 *   if (guard) return guard;
 */
export async function assertApiPermission(required: string[] | string) {
  const reqList = Array.isArray(required) ? required : [required];

  const { user, error } = await getSessionUser();
  if (error) return bad(error, 401);
  if (!user) return bad("Not authenticated", 401);

  const prof = await getProfile(user.id);
  if (!prof?.user_id) return bad("Profile not found", 404);
  if (prof.is_active === false) return bad("Inactive user", 403);

  const role = (prof.role || "viewer").toString();
  const {permissions:perms} = await getEffectivePermissions(user.id, normalizeRole(role));

  const missing = reqList.filter((p) => !perms.includes(p));
  if (missing.length) return bad(`Missing permission: ${missing.join(", ")}`, 403);

  return null;
}
