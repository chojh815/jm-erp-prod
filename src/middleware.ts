import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  if (process.env.RED_QUOTATIONS_READ_ONLY === "1" && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    return NextResponse.json({
      ok: false,
      error: "기존 RED 견적은 조회 전용입니다. Quotations 메뉴를 사용해 주세요.",
    }, { status: 409 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/red/quotations/:path*", "/api/red/quotation-versions/:path*"],
};
