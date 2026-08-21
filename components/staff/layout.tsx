// app/staff/layout.tsx

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";

/**
 * Middleware already blocks anonymous access to /staff/*. This second
 * check is not redundant: middleware verifies a token, this resolves
 * the actual session used for rendering, and a layout that assumed a
 * user would crash rather than redirect if that ever diverged.
 */

export default async function StaffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login?next=/staff");

  return (
    <AppShell
      user={{ id: session.userId, name: session.name, role: session.role }}
    >
      {children}
    </AppShell>
  );
}