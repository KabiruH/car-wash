// components/nav-bar.tsx

"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Brand } from "@/components/brand";
import { api } from "@/lib/api";
import type { SessionUser } from "@/lib/types";

/**
 * One navbar for the whole app. What it shows depends on who's
 * looking, but the frame never changes — so a cashier who signs in
 * doesn't feel like they've landed in a different product.
 *
 * Dark on every page: the marketing hero is dark, the staff screens
 * are light, and a bar that changes colour by route reads as a bug.
 */

export type NavItem = { href: string; label: string };

export function NavBar({
  items,
  user,
}: {
  items: NavItem[];
  user: SessionUser | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Receipts are a customer's end state — no navigation away from it
  if (pathname?.startsWith("/receipt")) return null;

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    // Exact match for section roots so /staff isn't "active" on
    // /staff/transactions and vice versa
    if (href === "/staff" || href === "/admin") return pathname === href;
    return pathname?.startsWith(href);
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await api.post("/api/auth/logout");
    } catch {
      // Get them off the screen regardless
    }
    setOpen(false);
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-ink text-foam">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Brand size="sm" invert href={user ? "/staff" : "/"} />

        {/* Desktop */}
        <nav className="hidden items-center gap-1 md:flex">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                isActive(item.href)
                  ? "bg-white/15 text-foam"
                  : "text-steel hover:bg-white/10 hover:text-foam"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {user ? (
            <>
              <span className="text-right text-xs leading-tight">
                <span className="block font-semibold">{user.name}</span>
                <span className="block text-steel">
                  {user.role === "ADMIN" ? "Owner" : "Cashier"}
                </span>
              </span>
              <button
                onClick={signOut}
                disabled={signingOut}
                className="rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold transition hover:bg-white/10 disabled:opacity-50"
              >
                {signingOut ? "…" : "Sign out"}
              </button>
            </>
          ) : (
            <Link href="/pay" className="btn btn-primary min-h-10! px-4! text-sm">
              Pay for a wash
            </Link>
          )}
        </div>

        {/* Mobile toggle */}
        <button
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label="Menu"
          className="rounded-lg border border-white/20 px-3 py-2 text-sm md:hidden"
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>

      {/* Mobile panel */}
      {open && (
        <div className="border-t border-white/10 px-4 py-3 md:hidden">
          {user && (
            <p className="mb-3 text-xs text-steel">
              Signed in as{" "}
              <span className="font-semibold text-foam">{user.name}</span>
            </p>
          )}

          <nav>
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={`block rounded-lg px-3 py-3 text-sm font-medium ${
                      isActive(item.href)
                        ? "bg-white/15 text-foam"
                        : "text-steel"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-3 border-t border-white/10 pt-3">
            {user ? (
              <button
                onClick={signOut}
                disabled={signingOut}
                className="w-full rounded-lg border border-white/20 py-3 text-sm font-semibold"
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            ) : (
              <Link
                href="/pay"
                onClick={() => setOpen(false)}
                className="btn btn-primary w-full"
              >
                Pay for a wash
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}