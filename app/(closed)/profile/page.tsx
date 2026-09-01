// app/(closed)/profile/page.tsx

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { formatPhone } from "@/lib/format";
import type { SessionUser } from "@/lib/types";

/**
 * Your own account. The only thing you can change here is your
 * password — name, phone and role belong to the owner, because a
 * cashier editing their own role would defeat the point of having
 * one.
 */

export default function ProfilePage() {
  const router = useRouter();

  const [user, setUser] = useState<SessionUser | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<SessionUser>("/api/auth/me")
      .then(setUser)
      .catch(() => undefined);
  }, []);

  async function save() {
    if (next !== confirm) {
      return setError("The two new passwords don't match");
    }

    if (next.length < 8) {
      return setError("Password must be at least 8 characters");
    }

    setError(null);
    setBusy(true);

    try {
      await api.put(`/api/users/${user!.id}/password`, {
        currentPassword: current,
        newPassword: next,
      });

      // Changing your own password ends every session, including
      // one left open on the shared tablet
      router.push("/login");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "Couldn't change it"
      );
    } finally {
      setBusy(false);
    }
  }

  if (!user) {
    return <p className="py-16 text-center text-deep/50">Loading…</p>;
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <header>
        <h1 className="text-2xl">{user.name}</h1>
        <p className="text-sm text-deep/60">
          {user.role === "ADMIN" ? "Owner" : "Cashier"}
        </p>
      </header>

      <section className="rounded-xl border border-steel/30 bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-deep/60">
          Change password
        </h2>

        <p className="mt-2 text-sm text-deep/70">
          Pick something only you know. Your cash entries and job records
          carry your name, so anyone with your password can act as you.
        </p>

        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
              Current password
            </span>
            <input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              className="input"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
              New password
            </span>
            <input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
              className="input"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
              Repeat new password
            </span>
            <input
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && save()}
              className="input"
            />
          </label>
        </div>

        {error && (
          <p className="mt-3 text-sm font-medium text-red-700">{error}</p>
        )}

        <button
          className="btn btn-primary mt-4 w-full"
          onClick={save}
          disabled={busy || !current || !next || !confirm}
        >
          {busy ? "Saving…" : "Change password"}
        </button>

        <p className="mt-3 text-xs text-deep/60">
          You&apos;ll be signed out and will need to sign in again.
        </p>
      </section>
    </div>
  );
}