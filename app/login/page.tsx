// app/login/page.tsx

"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";

/**
 * Staff sign in. Not linked from the navbar — staff bookmark it, and
 * a "Staff sign in" link on a customer-facing site is an invitation
 * to poke at it.
 *
 * Phone rather than email: it's already unique in the users table,
 * and it's what a cashier in Nairobi knows by heart.
 */

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!phone.trim() || !password) {
      return setError("Enter your phone number and password");
    }

    setError(null);
    setBusy(true);

    try {
      const user = await api.post<{ id: string; name: string; role: string }>(
        "/api/auth/login",
        { phone, password }
      );

      router.push(next ?? (user.role === "ADMIN" ? "/admin" : "/staff"));
      // Without this the navbar keeps rendering the signed-out links
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn't sign in. Check your connection and try again."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-ink px-5 py-16 text-foam">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl">Staff sign in</h1>
        <p className="mt-1 text-sm text-steel">
          Use the number the owner registered for you.
        </p>

        <div className="mt-8 space-y-4">
          <div>
            <label
              htmlFor="phone"
              className="mb-2 block text-sm font-semibold text-steel"
            >
              Phone number
            </label>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="username"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="0712 345 678"
              className="w-full rounded-xl border-2 border-white/15 bg-white/5 px-4 py-4 text-lg placeholder:text-steel/50"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-semibold text-steel"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && submit()}
              className="w-full rounded-xl border-2 border-white/15 bg-white/5 px-4 py-4 text-lg"
            />
          </div>
        </div>

        {error && <p className="mt-4 text-sm text-plate">{error}</p>}

        <button
          className="btn btn-primary mt-6 w-full"
          onClick={submit}
          disabled={busy}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>

        <p className="mt-6 text-center text-xs text-steel">
          Forgot your password? The owner can reset it.
        </p>
      </div>
    </main>
  );
}