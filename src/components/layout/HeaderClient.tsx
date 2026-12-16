"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabaseClient";
import { usePermissions } from "@/components/auth/PermissionsProvider";
import SignOutBtn from "@/components/auth/SignOutBtn";

/**
 * HeaderClient – Black Chrome (Option A)
 * - Logo size slightly increased (40px)
 * - Thin shine line for subtle premium look
 * - Home route: /home (prevents login flash)
 */
export default function HeaderClient({ user }: { user: any }) {
  const pathname = usePathname();
  const { email, role } = usePermissions();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  // The root layout survives client-side navigation from /login.
  useEffect(() => {
    const { data: { subscription } } = createSupabaseBrowserClient().auth.onAuthStateChange(
      (event, session) => {
        if (session?.user) setSignedIn(true);
        else if (event === "SIGNED_OUT") setSignedIn(false);
      },
    );
    return () => subscription.unsubscribe();
  }, []);
  if (pathname === "/login") return null;

  return (
    <header className="h-16 print:hidden">
      <div className="fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between gap-2 border-b bg-white px-3 pl-16 lg:pl-3">
      <Link
        href="/home"
        prefetch={false}
        className="flex min-w-0 items-center gap-3 select-none group"
        aria-label="Go to Home"
      >
        {/* Black Chrome Logo Badge */}
        <div
          className="relative h-10 w-10 shrink-0 rounded-xl overflow-hidden shadow-[0_6px_18px_rgba(0,0,0,0.18)]"
          aria-hidden="true"
        >
          <div className="absolute inset-0 bg-gradient-to-br from-zinc-950 via-zinc-700 to-zinc-950" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.22),transparent_55%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/35" />
          <div className="absolute inset-0 rounded-xl ring-1 ring-white/10" />
          <div className="absolute inset-0 rounded-xl ring-1 ring-black/35" />

          {/* Thin shine */}
          <div
            className="absolute -inset-x-6 top-0 bottom-0 rotate-12
                       bg-gradient-to-r from-transparent via-white/35 to-transparent
                       opacity-0 group-hover:opacity-100
                       [animation:jmShineThin_2.8s_ease-in-out_infinite]
                       motion-reduce:animate-none"
          />

          <div className="relative z-10 h-full w-full flex items-center justify-center">
            <span className="text-[12px] font-bold tracking-tight text-white drop-shadow-sm">
              JM
            </span>
          </div>
        </div>

        {/* Text */}
        <div className="flex min-w-0 flex-col truncate leading-tight">
          <div className="text-sm font-semibold text-slate-900 group-hover:underline">
            JM ERP
          </div>
          <div className="hidden text-[11px] text-slate-500 sm:block">
            Excellence in Every Detail
          </div>
        </div>

        <style jsx>{`
          @keyframes jmShineThin {
            0% {
              transform: translateX(-70%) rotate(12deg);
            }
            40% {
              transform: translateX(70%) rotate(12deg);
            }
            100% {
              transform: translateX(70%) rotate(12deg);
            }
          }
        `}</style>
      </Link>

      <div className="shrink-0 whitespace-nowrap">
        {(signedIn ?? Boolean(user || email || role)) && <SignOutBtn />}
      </div>
      </div>
    </header>
  );
}
