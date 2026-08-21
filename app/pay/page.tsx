"use client";

import { useState } from "react";
import { normalizePlate, plateError } from "@/lib/plate";
import { formatKES, phoneError } from "@/lib/format";

/**
 * The QR target. Two states behind one page:
 *
 *   plate has an open job  -> show the bill, read-only, pay it
 *   plate has no open job  -> customer declares services themselves
 *
 * "Open" = IN_SERVICE or AWAITING_PAYMENT within the configured
 * window (default 6h), resolved server-side by /api/jobs/lookup.
 */

type ServiceOption = {
  id: string;
  name: string;
  description: string | null;
  price: string;
};

type OpenJob = {
  id: string;
  jobNumber: string;
  plateNumber: string;
  status: "IN_SERVICE" | "AWAITING_PAYMENT";
  items: { id: string; name: string; price: string }[];
  balance: string;
};

type Step = "plate" | "bill" | "declare" | "paying" | "done";

export default function PayPage() {
  const [step, setStep] = useState<Step>("plate");
  const [plate, setPlate] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [job, setJob] = useState<OpenJob | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [selected, setSelected] = useState<string[]>([]);

  const selectedTotal = services
    .filter((s) => selected.includes(s.id))
    .reduce((sum, s) => sum + Number(s.price), 0);

  async function lookupPlate() {
    const problem = plateError(plate);
    if (problem) return setError(problem);

    setError(null);
    setBusy(true);
    try {
      const res = await fetch(
        `/api/jobs/lookup?plate=${encodeURIComponent(normalizePlate(plate))}`
      );
      if (!res.ok) throw new Error("lookup failed");
      const data = await res.json();

      if (data.job) {
        setJob(data.job);
        setStep("bill");
      } else {
        setServices(data.services ?? []);
        setStep("declare");
      }
    } catch {
      setError("Couldn't reach the system. Try again, or ask the attendant.");
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    const problem = phoneError(phone);
    if (problem) return setError(problem);
    if (step === "declare" && selected.length === 0) {
      return setError("Choose at least one service");
    }

    setError(null);
    setBusy(true);
    setStep("paying");

    try {
      const res = await fetch("/api/payments/stk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plate: normalizePlate(plate),
          phone,
          jobId: job?.id ?? null,
          serviceIds: job ? null : selected,
        }),
      });
      if (!res.ok) throw new Error("stk failed");
      // Polling for the Daraja callback happens in the next build step
      setStep("done");
    } catch {
      setError("Payment request didn't go through. Try again.");
      setStep(job ? "bill" : "declare");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-ink px-5 py-10 text-foam">
      <div className="mx-auto w-full max-w-md">
        <header className="mb-8">
          <h1 className="text-2xl">Clean Republiq</h1>
          <p className="text-sm text-steel">Pay for your wash</p>
        </header>

        {/* Step 1 — the plate IS the login */}
        {step === "plate" && (
          <section>
            <label
              htmlFor="plate"
              className="mb-3 block text-sm font-semibold text-steel"
            >
              Your number plate
            </label>
            <input
              id="plate"
              className="plate-input"
              value={plate}
              onChange={(e) => setPlate(e.target.value)}
              placeholder="KDA 123A"
              autoCapitalize="characters"
              autoComplete="off"
              inputMode="text"
              enterKeyHint="go"
              onKeyDown={(e) => e.key === "Enter" && lookupPlate()}
            />

            {error && <p className="mt-3 text-sm text-plate">{error}</p>}

            <button
              className="btn btn-primary mt-6 w-full"
              onClick={lookupPlate}
              disabled={busy}
            >
              {busy ? "Checking…" : "Continue"}
            </button>
          </section>
        )}

        {/* Step 2a — attendant already logged this car */}
        {step === "bill" && job && (
          <section>
            <div className="mb-6 flex items-center gap-3">
              <span className="plate plate-sm">{job.plateNumber}</span>
              <span className="text-xs uppercase tracking-wider text-steel">
                {job.jobNumber}
              </span>
            </div>

            <ul className="divide-y divide-white/10 rounded-xl bg-white/5 p-1">
              {job.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between px-4 py-3"
                >
                  <span>{item.name}</span>
                  <span className="font-semibold">{formatKES(item.price)}</span>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex items-center justify-between text-lg font-bold">
              <span>To pay</span>
              <span>{formatKES(job.balance)}</span>
            </div>

            <PhoneField phone={phone} setPhone={setPhone} />
            {error && <p className="mt-3 text-sm text-plate">{error}</p>}

            <button
              className="btn btn-primary mt-6 w-full"
              onClick={pay}
              disabled={busy}
            >
              Pay {formatKES(job.balance)}
            </button>
          </section>
        )}

        {/* Step 2b — no open job, customer declares what was done */}
        {step === "declare" && (
          <section>
            <div className="mb-6 flex items-center gap-3">
              <span className="plate plate-sm">{normalizePlate(plate)}</span>
            </div>

            <p className="mb-4 text-sm text-steel">
              We don&apos;t have a bill for this plate yet. Choose what was
              done — the attendant will check before you leave.
            </p>

            <ul className="space-y-2">
              {services.map((service) => {
                const isOn = selected.includes(service.id);
                return (
                  <li key={service.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setSelected((prev) =>
                          isOn
                            ? prev.filter((id) => id !== service.id)
                            : [...prev, service.id]
                        )
                      }
                      aria-pressed={isOn}
                      className={`flex w-full items-center justify-between rounded-xl border-2 px-4 py-4 text-left transition ${
                        isOn
                          ? "border-rinse bg-rinse/15"
                          : "border-white/10 bg-white/5"
                      }`}
                    >
                      <span>
                        <span className="block font-semibold">
                          {service.name}
                        </span>
                        {service.description && (
                          <span className="block text-xs text-steel">
                            {service.description}
                          </span>
                        )}
                      </span>
                      <span className="font-semibold">
                        {formatKES(service.price)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 flex items-center justify-between text-lg font-bold">
              <span>Total</span>
              <span>{formatKES(selectedTotal)}</span>
            </div>

            <PhoneField phone={phone} setPhone={setPhone} />
            {error && <p className="mt-3 text-sm text-plate">{error}</p>}

            <button
              className="btn btn-primary mt-6 w-full"
              onClick={pay}
              disabled={busy || selected.length === 0}
            >
              Pay {formatKES(selectedTotal)}
            </button>
          </section>
        )}

        {step === "paying" && (
          <section className="py-12 text-center">
            <p className="text-lg font-semibold">Check your phone</p>
            <p className="mt-2 text-sm text-steel">
              Enter your M-Pesa PIN to approve the payment.
            </p>
          </section>
        )}

        {step === "done" && (
          <section className="py-12 text-center">
            <p className="text-lg font-semibold">Payment sent</p>
            <p className="mt-2 text-sm text-steel">
              Your receipt appears here once M-Pesa confirms.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}

function PhoneField({
  phone,
  setPhone,
}: {
  phone: string;
  setPhone: (value: string) => void;
}) {
  return (
    <div className="mt-6">
      <label htmlFor="phone" className="mb-2 block text-sm font-semibold text-steel">
        M-Pesa number
      </label>
      <input
        id="phone"
        type="tel"
        inputMode="numeric"
        autoComplete="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder="0712 345 678"
        className="w-full rounded-xl border-2 border-white/15 bg-white/5 px-4 py-4 text-lg text-foam placeholder:text-steel/50"
      />
    </div>
  );
}