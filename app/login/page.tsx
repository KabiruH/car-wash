"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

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
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, password }),
      });

      if (res.status === 401) {
        setError("That phone number and password don't match");
        return;
      }
      if (!res.ok) throw new Error("login failed");

      const { role } = await res.json();
      router.push(next ?? (role === "ADMIN" ? "/admin" : "/staff"));
      router.refresh();
    } catch {
      setError("Couldn't sign in. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink px-5 py-12 text-foam">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl">Staff sign in</h1>
        <p className="mt-1 text-sm text-steel">Clean Republiq Auto Wash</p>

        <div className="mt-8 space-y-4">
          <div>
            <label htmlFor="phone" className="mb-2 block text-sm font-semibold text-steel">
              Phone number
            </label>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="username"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border-2 border-white/15 bg-white/5 px-4 py-4 text-lg placeholder:text-steel/50"
              placeholder="0712 345 678"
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
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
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
      </div>
    </main>
  );
}