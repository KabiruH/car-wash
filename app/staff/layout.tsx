// app/staff/layout.tsx

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

/**
 * Auth guard only — the navbar now lives in the root layout, so this
 * layout's job is just to make sure nobody renders these screens
 * without a session.
 */

export default async function StaffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login?next=/staff");

  return <div className="mx-auto max-w-6xl px-4 py-6">{children}</div>;
}