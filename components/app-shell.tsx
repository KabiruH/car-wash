// components/app-shell.tsx

import Link from "next/link";
import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/staff/sign-out-button";
import type { SessionUser } from "@/lib/types";

/**
 * The frame around every signed-in screen.
 *
 * Two things it does that matter operationally:
 *   - the signed-in name sits in the header at all times, because
 *     the tablet is shared and verified_by only means something if
 *     the person tapping knows whose name is on it
 *   - sign out is one tap, not buried in a menu, for the same reason
 */

type NavItem = { href: string; label: string; adminOnly?: boolean };

const NAV: NavItem[] = [
  { href: "/staff", label: "Queue" },
  { href: "/staff/transactions", label: "Transactions" },
  { href: "/staff/vehicles", label: "Vehicles" },
  { href: "/admin", label: "Dashboard", adminOnly: true },
  { href: "/admin/services", label: "Services", adminOnly: true },
  { href: "/admin/reports", label: "Reports", adminOnly: true },
  { href: "/admin/staff", label: "Staff", adminOnly: true },
  { href: "/admin/settings", label: "Settings", adminOnly: true },
];

export function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const items = NAV.filter((item) => !item.adminOnly || user.role === "ADMIN");

  return (
    <div className="min-h-screen bg-foam">
      <header className="sticky top-0 z-20 border-b border-steel/25 bg-ink text-foam">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Brand size="sm" invert href="/staff" />

          <div className="flex items-center gap-3">
            <span className="hidden text-right text-xs leading-tight sm:block">
              <span className="block font-semibold">{user.name}</span>
              <span className="block text-steel">
                {user.role === "ADMIN" ? "Owner" : "Cashier"}
              </span>
            </span>
            <SignOutButton />
          </div>
        </div>

        {/* Horizontal scroll rather than a hamburger — one tap to any
            screen, which matters more than tidiness on a tablet */}
        <nav className="mx-auto max-w-6xl overflow-x-auto px-4">
          <ul className="flex gap-1 pb-2">
            {items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="block whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-steel transition hover:bg-white/10 hover:text-foam"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}