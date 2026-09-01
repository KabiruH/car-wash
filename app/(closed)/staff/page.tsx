// app/(closed)/staff/page.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatPhone } from "@/lib/format";

/**
 * Staff accounts.
 *
 * There is no delete. Every cash payment carries recordedById and
 * every job carries createdById, so removing a user would break the
 * audit trail the owner is paying for. Deactivation keeps the
 * history and takes away the access.
 */

type Staff = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  role: "ADMIN" | "CASHIER";
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
};

export default function StaffPage() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  // Shown once, after a create or reset
  const [issued, setIssued] = useState<{ name: string; password: string } | null>(
    null
  );

  const load = useCallback(async () => {
    try {
      const [data, session] = await Promise.all([
        api.get<{ users: Staff[] }>("/api/users"),
        api.get<{ id: string }>("/api/auth/me"),
      ]);
      setStaff(data.users);
      setMe(session.id);
      setError(null);
    } catch {
      setError("Couldn't load staff.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return <p className="py-16 text-center text-deep/50">Loading…</p>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl">Staff</h1>
          <p className="text-sm text-deep/60">
            Who can sign in, and what they can see.
          </p>
        </div>

        {!adding && (
          <button
            className="btn btn-primary !min-h-11 !px-4 text-sm"
            onClick={() => setAdding(true)}
          >
            Add staff
          </button>
        )}
      </header>

      {error && <p className="text-sm font-medium text-red-700">{error}</p>}

      {/* The password, shown once and never again */}
      {issued && (
        <div className="rounded-xl border-2 border-plate bg-plate/20 p-4">
          <p className="font-bold">Password for {issued.name}</p>
          <p className="my-3 font-display text-3xl font-extrabold tracking-wide">
            {issued.password}
          </p>
          <p className="text-sm text-deep/70">
            Read this to them now — it can&apos;t be shown again. They&apos;ll
            be asked to choose their own the first time they sign in.
          </p>
          <button
            onClick={() => setIssued(null)}
            className="btn-outline mt-3"
          >
            Done
          </button>
        </div>
      )}

      {adding && (
        <StaffForm
          onCancel={() => setAdding(false)}
          onSaved={(result) => {
            setAdding(false);
            if (result) setIssued(result);
            load();
          }}
        />
      )}

      <ul className="divide-y divide-steel/25 overflow-hidden rounded-xl border border-steel/30 bg-white">
        {staff.map((person) =>
          editing === person.id ? (
            <li key={person.id} className="p-3">
              <StaffForm
                person={person}
                onCancel={() => setEditing(null)}
                onSaved={() => {
                  setEditing(null);
                  load();
                }}
              />
            </li>
          ) : (
            <li
              key={person.id}
              className={`p-4 ${person.isActive ? "" : "opacity-55"}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {person.name}
                    {person.id === me && (
                      <span className="ml-2 text-xs font-normal text-deep/50">
                        you
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-deep/60">
                    {formatPhone(person.phone)}
                  </p>

                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    <span
                      className={`rounded-full px-2 py-1 font-semibold ${
                        person.role === "ADMIN"
                          ? "bg-ink text-foam"
                          : "bg-foam text-deep"
                      }`}
                    >
                      {person.role === "ADMIN" ? "Owner" : "Cashier"}
                    </span>

                    {!person.isActive && (
                      <span className="rounded-full bg-steel/30 px-2 py-1 font-semibold">
                        Deactivated
                      </span>
                    )}

                    {person.mustChangePassword && person.isActive && (
                      <span className="rounded-full bg-plate/40 px-2 py-1 font-semibold">
                        Hasn&apos;t set their own password
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => setEditing(person.id)}
                    className="min-h-11 rounded-lg border-2 border-deep/20 px-4 text-sm font-semibold text-deep"
                  >
                    Edit
                  </button>

                  <ResetButton
                    person={person}
                    onIssued={(password) => {
                      setIssued({ name: person.name, password });
                      load();
                    }}
                  />
                </div>
              </div>
            </li>
          )
        )}
      </ul>
    </div>
  );
}

function ResetButton({
  person,
  onIssued,
}: {
  person: Staff;
  onIssued: (password: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function reset() {
    if (
      !confirm(
        `Reset ${person.name}'s password? They'll need the new one to sign in.`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      // No newPassword: the server generates the surname-plus-digits
      // string and returns it once
      const result = await api.put<{ temporaryPassword: string | null }>(
        `/api/users/${person.id}/password`,
        {}
      );
      if (result.temporaryPassword) onIssued(result.temporaryPassword);
    } catch {
      alert("Couldn't reset the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={reset}
      disabled={busy}
      className="min-h-11 rounded-lg border-2 border-deep/20 px-4 text-sm font-semibold text-deep disabled:opacity-40"
    >
      {busy ? "…" : "Reset password"}
    </button>
  );
}

function StaffForm({
  person,
  onCancel,
  onSaved,
}: {
  person?: Staff;
  onCancel: () => void;
  onSaved: (issued: { name: string; password: string } | null) => void;
}) {
  const [name, setName] = useState(person?.name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [role, setRole] = useState<"ADMIN" | "CASHIER">(
    person?.role ?? "CASHIER"
  );
  const [isActive, setIsActive] = useState(person?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mirrors generateInitialPassword on the server, so the admin can
  // see what they'll be reading out before they commit
  const preview = (() => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const surname = parts.length > 1 ? parts[parts.length - 1] : parts[0] ?? "";
    const letters = surname.replace(/[^a-z]/gi, "");
    if (!letters) return null;

    const stem = letters.charAt(0).toUpperCase() + letters.slice(1, 4).toLowerCase();
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 4) return null;

    return `${stem}${digits.slice(-Math.max(4, 8 - stem.length))}`;
  })();

  async function save() {
    setError(null);
    setBusy(true);

    try {
      if (person) {
        await api.patch(`/api/users/${person.id}`, {
          name,
          phone,
          email: email || null,
          role,
          isActive,
        });
        onSaved(null);
      } else {
        const result = await api.post<{ temporaryPassword: string }>(
          "/api/users",
          { name, phone, email: email || null, role }
        );
        onSaved({ name, password: result.temporaryPassword });
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border-2 border-rinse bg-white p-3 sm:p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Full name
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Grace Wanjiku"
            className="input"
            autoFocus
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Phone (they sign in with this)
          </span>
          <input
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="0712 345 678"
            className="input"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Role
          </span>
          <select
            value={role}
            onChange={(event) =>
              setRole(event.target.value as "ADMIN" | "CASHIER")
            }
            className="input"
          >
            <option value="CASHIER">Cashier</option>
            <option value="ADMIN">Owner</option>
          </select>
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Email <span className="font-normal normal-case">(optional)</span>
          </span>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="input"
          />
        </label>
      </div>

      {!person && preview && (
        <p className="mt-3 rounded-lg bg-foam px-3 py-2 text-sm">
          Their first password will be{" "}
          <strong className="font-display">{preview}</strong> — surname and
          phone digits. They&apos;ll be asked to change it after signing in.
        </p>
      )}

      {person && (
        <label className="mt-3 flex items-center gap-3">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
            className="h-5 w-5"
          />
          <span className="text-sm">
            Can sign in
            <span className="block text-xs text-deep/60">
              Unticking keeps their history but blocks access.
            </span>
          </span>
        </label>
      )}

      {error && <p className="mt-3 text-sm font-medium text-red-700">{error}</p>}

      <div className="mt-4 flex gap-2">
        <button
          className="btn btn-primary !min-h-12 flex-1 sm:flex-none"
          onClick={save}
          disabled={busy || !name.trim() || !phone.trim()}
        >
          {busy ? "Saving…" : person ? "Save changes" : "Create account"}
        </button>
        <button onClick={onCancel} className="btn-outline">
          Cancel
        </button>
      </div>
    </div>
  );
}