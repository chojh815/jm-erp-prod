// src/app/api/me/permissions/route.ts
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {getEffectivePermissions,normalizeRole} from "./effectiveAccess";



/** ✅ Route Handler용 Supabase SSR Client (쿠키 기반 세션) */
function createSupabaseRouteClient() {
  const cookieStore = cookies();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anon) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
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

export class ApiIdentityError extends Error {
  constructor(
    message: string,
    public status = 500,
  ) {
    super(message);
  }
}
export async function getApiIdentity() {
  const { user, error: authErr } = await getSessionUser();
  if (authErr) throw new ApiIdentityError(authErr, 401);
  if (!user) throw new ApiIdentityError("Not authenticated", 401);

  const { data: prof, error: pErr } = await supabaseAdmin
    .from("user_profiles")
    .select("user_id,email,name,role,is_active")
    .eq("user_id", user.id)
    .maybeSingle();

  if (pErr) throw new ApiIdentityError(pErr.message, 500);
  if (!prof?.user_id) throw new ApiIdentityError("Profile not found", 404);
  if (prof.is_active === false)
    throw new ApiIdentityError("Inactive user", 403);

  // ✅ role 정규화: admin은 전체 권한 예외로 유지
  const role = normalizeRole(prof.role);

  const { permissions, overrides } = await getEffectivePermissions(
    user.id,
    role,
  );

  return {
    role,
    permissions,
    user: {
      id: user.id,
      email: prof.email || user.email || null,
      name: prof.name || null,
      role,
    },
    overrides,
  };
}
