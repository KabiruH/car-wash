// app/admin/layout.tsx

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();

  if (!session) redirect("/login?next=/admin");

  // A cashier who lands here through a stale link goes to their own
  // screen rather than seeing an error
  if (session.role !== "ADMIN") redirect("/staff");

  return (
    <AppShell
      user={{ id: session.userId, name: session.name, role: session.role }}
    >
      {children}
    </AppShell>
  );
}