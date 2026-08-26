// app/pay/page.tsx

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { normalizePlate, plateError } from "@/lib/plate";
import { formatKES, phoneError } from "@/lib/format";
import type {
  Job,
  LookupResponse,
  PaymentStatusResponse,
  ServiceOption,
  StkResponse,
} from "@/lib/types";

/**
 * The QR target. Stickers around the wash all point here.
 *
 * Flow:
 *   plate -> lookup
 *     open job found   -> read-only bill -> pay
 *     nothing found    -> customer declares services -> pay
 *   pay -> STK push -> poll status -> receipt
 *
 * Everything is sized for one hand, in sunlight, next to a wet car.
 */

type Step = "plate" | "bill" | "declare" | "waiting" | "done" | "failed";

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 120_000;

export default function PayPage() {
  const [step, setStep] = useState<Step>("plate");
  const [plate, setPlate] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [job, setJob] = useState<Job | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [offers, setOffers] = useState<ServiceOption[]>([]);
  const [selected, setSelected] = useState<string[]>([]);

  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [result, setResult] = useState<PaymentStatusResponse | null>(null);
  const [waitMessage, setWaitMessage] = useState("");

  const pollStarted = useRef<number>(0);

  const allOptions = [...services, ...offers];
  const selectedTotal = allOptions
    .filter((option) => selected.includes(option.id))
    .reduce((sum, option) => sum + Number(option.price), 0);

  const amountDue = job ? Number(job.balance) : selectedTotal;

  // ── Step 1: plate lookup ──────────────────────────────
  async function lookup() {
    const problem = plateError(plate);
    if (problem) return setError(problem);

    setError(null);
    setBusy(true);

    try {
      const data = await api.get<LookupResponse>(
        `/api/jobs/lookup?plate=${encodeURIComponent(normalizePlate(plate))}`
      );

      if (data.job && data.settled) {
        // Already paid — show them the receipt rather than a bill
        setJob(data.job);
        setResult({
          paymentId: "",
          status: "PAID",
          amount: data.job.paid,
          mpesaReceiptNumber: null,
          paidAt: null,
          job: {
            id: data.job.id,
            jobNumber: data.job.jobNumber,
            plateNumber: data.job.plateNumber,
            status: data.job.status,
            total: data.job.total,
            paid: data.job.paid,
            balance: data.job.balance,
          },
          receipt: null,
        });
        setStep("done");
        return;
      }

      if (data.job) {
        setJob(data.job);
        // Prefill the number the attendant already took
        if (data.job.customerPhone) setPhone(data.job.customerPhone);
        setStep("bill");
        return;
      }

      setServices(data.services ?? []);
      setOffers(data.offers ?? []);
      setStep("declare");
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Couldn't reach the system. Ask the attendant."
      );
    } finally {
      setBusy(false);
    }
  }

  // ── Step 2: fire the STK push ─────────────────────────
  async function pay() {
    const problem = phoneError(phone);
    if (problem) return setError(problem);

    if (!job && selected.length === 0) {
      return setError("Choose at least one service");
    }

    setError(null);
    setBusy(true);

    try {
      const serviceIds = services
        .filter((service) => selected.includes(service.id))
        .map((service) => service.id);

      const offerIds = offers
        .filter((offer) => selected.includes(offer.id))
        .map((offer) => offer.id);

      const data = await api.post<StkResponse>("/api/payments/stk", {
        plate: normalizePlate(plate),
        phone,
        jobId: job?.id ?? null,
        serviceIds: job ? null : serviceIds,
        offerIds: job ? null : offerIds,
      });

      setPaymentId(data.paymentId);
      setWaitMessage(data.message);
      pollStarted.current = Date.now();
      setStep("waiting");
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "Payment request failed"
      );
    } finally {
      setBusy(false);
    }
  }

  // ── Step 3: poll until Daraja resolves ────────────────
  const poll = useCallback(async () => {
    if (!paymentId) return;

    try {
      const data = await api.get<PaymentStatusResponse>(
        `/api/payments/${paymentId}/status`
      );

      if (data.status === "PAID") {
        setResult(data);
        setStep("done");
        return;
      }

      if (data.status === "FAILED" || data.status === "CANCELLED") {
        setResult(data);
        setError(
          data.status === "CANCELLED"
            ? "You cancelled the payment."
            : "The payment didn't go through."
        );
        setStep("failed");
        return;
      }

      // Still pending — give up after two minutes
      if (Date.now() - pollStarted.current > POLL_TIMEOUT_MS) {
        setError("No response from M-Pesa. Try again or pay the attendant.");
        setStep("failed");
      }
    } catch {
      // A dropped poll isn't fatal; the next tick retries
    }
  }, [paymentId]);

  useEffect(() => {
    if (step !== "waiting") return;

    const timer = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [step, poll]);

  function retry() {
    setError(null);
    setPaymentId(null);
    setResult(null);
    setStep(job ? "bill" : "declare");
  }

  function startOver() {
    setStep("plate");
    setPlate("");
    setPhone("");
    setJob(null);
    setSelected([]);
    setPaymentId(null);
    setResult(null);
    setError(null);
  }

  return (
    // flex-1 rather than min-h-screen: the navbar already takes
    // height off the top, and min-h-screen would push a scrollbar
    // onto every step of the flow.
    <main className="flex-1 bg-ink px-5 py-8 text-foam">
      <div className="mx-auto w-full max-w-md">
        {/* No brand here — the navbar carries it. This is just the
            step label, so the customer knows where they are. */}
        <p className="mb-8 text-sm font-semibold uppercase tracking-[0.16em] text-rinse">
          {step === "done"
            ? "Payment complete"
            : step === "failed"
              ? "Payment not completed"
              : "Pay for your wash"}
        </p>

        {/* ── Plate entry ────────────────────────────── */}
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
              onChange={(event) => setPlate(event.target.value)}
              placeholder="KDA 123A"
              autoCapitalize="characters"
              autoComplete="off"
              enterKeyHint="go"
              onKeyDown={(event) => event.key === "Enter" && lookup()}
            />

            {error && <p className="mt-3 text-sm text-plate">{error}</p>}

            <button
              className="btn btn-primary mt-6 w-full"
              onClick={lookup}
              disabled={busy}
            >
              {busy ? "Checking…" : "Continue"}
            </button>

            <p className="mt-6 text-center text-xs text-steel">
              Paying cash? Hand it to the attendant instead.
            </p>
          </section>
        )}

        {/* ── Existing bill ──────────────────────────── */}
        {step === "bill" && job && (
          <section>
            <div className="mb-5 flex items-center gap-3">
              <span className="plate plate-sm">{job.plateNumber}</span>
              <span className="text-xs uppercase tracking-wider text-steel">
                {job.jobNumber}
              </span>
            </div>

            {job.status === "IN_SERVICE" && (
              <p className="mb-4 rounded-lg bg-rinse/15 px-4 py-3 text-sm">
                Your car is still being washed. You can pay now, or wait
                until it&apos;s done.
              </p>
            )}

            <ItemList items={job.items} />

            {Number(job.paid) > 0 && (
              <div className="mt-3 flex items-center justify-between text-sm text-steel">
                <span>Already paid</span>
                <span>{formatKES(job.paid)}</span>
              </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-lg font-bold">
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
              {busy ? "Sending…" : `Pay ${formatKES(job.balance)}`}
            </button>

            <BackLink onClick={startOver} />
          </section>
        )}

        {/* ── Self-declaration ───────────────────────── */}
        {step === "declare" && (
          <section>
            <div className="mb-5 flex items-center gap-3">
              <span className="plate plate-sm">{normalizePlate(plate)}</span>
            </div>

            <p className="mb-4 text-sm text-steel">
              No bill yet for this plate. Choose what was done — the
              attendant checks before you leave.
            </p>

            <ul className="space-y-2">
              {allOptions.map((option) => {
                const isOn = selected.includes(option.id);

                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      aria-pressed={isOn}
                      onClick={() =>
                        setSelected((previous) =>
                          isOn
                            ? previous.filter((id) => id !== option.id)
                            : [...previous, option.id]
                        )
                      }
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-4 text-left transition ${
                        isOn
                          ? "border-rinse bg-rinse/15"
                          : "border-white/10 bg-white/5"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block font-semibold">
                          {option.name}
                        </span>
                        {option.description && (
                          <span className="block text-xs text-steel">
                            {option.description}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-semibold">
                        {formatKES(option.price)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-3 text-lg font-bold">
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
              {busy ? "Sending…" : `Pay ${formatKES(selectedTotal)}`}
            </button>

            <BackLink onClick={startOver} />
          </section>
        )}

        {/* ── Waiting on the PIN ─────────────────────── */}
        {step === "waiting" && (
          <section className="py-10 text-center">
            <div
              className="mx-auto mb-6 h-12 w-12 animate-spin rounded-full border-4 border-white/15 border-t-rinse"
              role="status"
              aria-label="Waiting for payment"
            />
            <p className="text-lg font-semibold">Check your phone</p>
            <p className="mx-auto mt-2 max-w-xs text-sm text-steel">
              {waitMessage || "Enter your M-Pesa PIN to approve the payment."}
            </p>
            <p className="mt-6 text-sm text-steel">
              Amount: <strong className="text-foam">{formatKES(amountDue)}</strong>
            </p>
          </section>
        )}

        {/* ── Paid ───────────────────────────────────── */}
        {step === "done" && (
          <section className="py-6 text-center">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-rinse text-2xl">
              ✓
            </div>

            <p className="text-lg font-semibold">Payment received</p>

            {result?.job && (
              <p className="mt-1 text-sm text-steel">
                {result.job.plateNumber} · {formatKES(result.job.paid)}
              </p>
            )}

            {result?.mpesaReceiptNumber && (
              <p className="mt-4 text-sm text-steel">
                M-Pesa code
                <br />
                <strong className="font-mono text-base text-foam">
                  {result.mpesaReceiptNumber}
                </strong>
              </p>
            )}

            {result?.receipt && (
              <Link
                href={`/receipt/${result.receipt.receiptNumber}`}
                className="btn btn-primary mt-8 w-full"
              >
                View receipt
              </Link>
            )}

            <button
              onClick={startOver}
              className="mt-3 w-full py-3 text-sm text-steel underline"
            >
              Pay for another car
            </button>
          </section>
        )}

        {/* ── Failed ─────────────────────────────────── */}
        {step === "failed" && (
          <section className="py-10 text-center">
            <p className="text-lg font-semibold">Payment not completed</p>
            <p className="mx-auto mt-2 max-w-xs text-sm text-steel">
              {error ?? "Something went wrong."}
            </p>

            <button className="btn btn-primary mt-8 w-full" onClick={retry}>
              Try again
            </button>

            <p className="mt-6 text-xs text-steel">
              Still stuck? The attendant can take cash.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}

function ItemList({ items }: { items: Job["items"] }) {
  return (
    <ul className="divide-y divide-white/10 rounded-xl bg-white/5">
      {items.map((item) => (
        <li
          key={item.id}
          className="flex items-center justify-between gap-3 px-4 py-3"
        >
          <span>{item.name}</span>
          <span className="shrink-0 font-semibold">{formatKES(item.price)}</span>
        </li>
      ))}
    </ul>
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
      <label
        htmlFor="phone"
        className="mb-2 block text-sm font-semibold text-steel"
      >
        M-Pesa number
      </label>
      <input
        id="phone"
        type="tel"
        inputMode="numeric"
        autoComplete="tel"
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        placeholder="0712 345 678"
        className="w-full rounded-xl border-2 border-white/15 bg-white/5 px-4 py-4 text-lg text-foam placeholder:text-steel/50"
      />
    </div>
  );
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="mt-4 w-full py-3 text-sm text-steel underline"
    >
      Different car
    </button>
  );
}