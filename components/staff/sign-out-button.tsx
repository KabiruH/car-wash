// components/staff/sign-out-button.tsx

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";

/**
 * Deliberately prominent. On a shared tablet, a cashier who forgets
 * to sign out means the next person's cash entries carry the wrong
 * name — which quietly breaks the accountability the whole audit
 * trail is for.
 */

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await api.post("/api/auth/logout");
      router.push("/login");
      router.refresh();
    } catch {
      // Even if the request fails, get them off the screen
      router.push("/login");
    }
  }

  return (
    <button
      onClick={signOut}
      disabled={busy}
      className="rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-foam transition hover:bg-white/10 disabled:opacity-50"
    >
      {busy ? "…" : "Sign out"}
    </button>
  );
}