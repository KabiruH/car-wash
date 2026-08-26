// components/site-nav.tsx

import { getSession } from "@/lib/auth";
import { NavBar, type NavItem } from "@/components/nav-bar";

/**
 * Resolves who's looking and hands the navbar its links.
 *
 * Server-side so the correct nav renders on first paint — a bar that
 * flashes "Sign in" before swapping to a cashier's menu looks broken
 * on a slow connection at the wash bay.
 */

const PUBLIC: NavItem[] = [
  { href: "/", label: "Home" },
  { href: "/#services", label: "Services" },
  { href: "/#find-us", label: "Find us" },
];

const CASHIER: NavItem[] = [
  { href: "/staff", label: "Queue" },
  { href: "/staff/transactions", label: "Transactions" },
  { href: "/staff/vehicles", label: "Vehicles" },
];

const ADMIN: NavItem[] = [
  { href: "/admin", label: "Dashboard" },
  { href: "/staff", label: "Queue" },
  { href: "/staff/transactions", label: "Transactions" },
  { href: "/admin/services", label: "Services" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/staff", label: "Staff" },
  { href: "/admin/settings", label: "Settings" },
];

export async function SiteNav() {
  const session = await getSession();

  if (!session) {
    return <NavBar items={PUBLIC} user={null} />;
  }

  return (
    <NavBar
      items={session.role === "ADMIN" ? ADMIN : CASHIER}
      user={{ id: session.userId, name: session.name, role: session.role }}
    />
  );
}