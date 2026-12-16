import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getEffectivePermissions, normalizeRole } from "@/lib/effectiveAccess";
import { menus, key } from "@/config/menuAccess";
import { requirements } from "@/config/routeAccess";

export async function middleware(request: NextRequest) {
  const { method, nextUrl } = request;
  let path: string;
  try {
    path = decodeURIComponent(nextUrl.pathname);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (
    method === "OPTIONS" ||
    path === "/api/auth/signout" ||
    path === "/api/me" ||
    path === "/api/me/permissions"
  )
    return NextResponse.next();
  const api = path.startsWith("/api/");
  function deny(status: number, error: string) {
    if (!api && status === 401) {
      const login = new URL("/login", request.url);
      if (path === "/quotations" || path.startsWith("/quotations/")) {
        login.searchParams.set("expired", "1");
        login.searchParams.set("redirectTo", nextUrl.pathname + nextUrl.search);
      }
      return NextResponse.redirect(login);
    }
    return api
      ? NextResponse.json(
          { success: false, ok: false, error, message: error },
          { status },
        )
      : new NextResponse(error, {
          status,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
  }
  if (
    process.env.RED_QUOTATIONS_READ_ONLY !== "0" &&
    /^\/api\/red\/quotation(s|-versions)(\/|$)/.test(path) &&
    !["GET", "HEAD"].includes(method)
  )
    return deny(
      409,
      "기존 RED 견적은 조회 전용입니다. Quotations 메뉴를 사용해 주세요.",
    );
  try {
    const body =
      method === "POST" &&
      /^\/api\/(bank-accounts\/(save|upsert)|orders|companies|dev\/products|production-batches)\/?$/.test(
        path,
      )
        ? await request.clone().json()
        : undefined;
    const needed = requirements(path, method, nextUrl.searchParams, body);
    if (!needed.length) return NextResponse.next();
    let response = NextResponse.next();
    const client = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll(values) {
            for (const { name, value } of values)
              request.cookies.set(name, value);
            response = NextResponse.next({
              request: { headers: request.headers },
            });
            for (const { name, value, options } of values)
              response.cookies.set(name, value, options);
          },
        },
      },
    );
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    if (error || !user) return deny(401, "로그인이 필요합니다.");
    const profile = await supabaseAdmin
      .from("user_profiles")
      .select("role,is_active")
      .eq("user_id", user.id)
      .maybeSingle();
    if (profile.error) throw profile.error;
    if (!profile.data || profile.data.is_active === false)
      return deny(403, "활성 사용자만 접근할 수 있습니다.");
    const role = normalizeRole(profile.data.role);
    if (role !== "admin" && !needed.includes("signedIn")) {
      const allowed =
        !needed.includes("admin") &&
        (await getEffectivePermissions(user.id, role)).permissions;
      if (path === "/home" && allowed && !allowed.includes(key("home"))) {
        const first = menus.find((m) => allowed.includes(key(m.id)));
        if (first) {
          const redirect = NextResponse.redirect(
            new URL(first.href, request.url),
          );
          for (const cookie of response.cookies.getAll())
            redirect.cookies.set(cookie);
          redirect.headers.set("Cache-Control", "private, no-store");
          return redirect;
        }
      }
      if (!allowed || !needed.some((k) => allowed.includes(k)))
        return deny(403, "이 메뉴 또는 작업에 대한 권한이 없습니다.");
    }
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return deny(503, "접근 권한을 확인하지 못했습니다. 다시 시도해 주세요.");
  }
}
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js).*)",
  ],
};
