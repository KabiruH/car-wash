// app/admin/layout.tsx

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

/**
 * Auth guard only. A cashier who lands here through a stale link
 * goes to their own screen rather than seeing an error.
 */

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();

  if (!session) redirect("/login?next=/admin");
  if (session.role !== "ADMIN") redirect("/staff");

  return <div className="mx-auto max-w-6xl px-4 py-6">{children}</div>;
}