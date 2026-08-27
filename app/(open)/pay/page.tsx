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
  OfferOption,
  PaymentStatusResponse,
  ServiceOption,
  StkResponse,
} from "@/lib/types";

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
  const [offers, setOffers] = useState<OfferOption[]>([]);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [selectedOffers, setSelectedOffers] = useState<string[]>([]);

  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [result, setResult] = useState<PaymentStatusResponse | null>(null);
  const [waitMessage, setWaitMessage] = useState("");

  const pollStarted = useRef<number>(0);

  const selectedTotal =
    services
      .filter((service) => selectedServices.includes(service.id))
      .reduce((sum, service) => sum + Number(service.price), 0) +
    offers
      .filter((offer) => selectedOffers.includes(offer.id))
      .reduce((sum, offer) => sum + Number(offer.price), 0);

  // What they'd have paid without the promos they picked
  const wouldHavePaid = offers
    .filter(
      (offer) => selectedOffers.includes(offer.id) && offer.basisService
    )
    .reduce(
      (sum, offer) =>
        sum + (Number(offer.basisService!.price) - Number(offer.price)),
      0
    );

      const headline = offers.reduce<OfferOption | null>((best, offer) => {
    if (!best) return offer;
    return Number(offer.discountPercent ?? 0) > Number(best.discountPercent ?? 0)
      ? offer
      : best;
  }, null);

  const headlinePercent = Number(headline?.discountPercent ?? 0);
  const headlineService = headline?.basisService?.name ?? headline?.name ?? "";

  const amountDue = job ? Number(job.balance) : selectedTotal;
  const nothingPicked =
    selectedServices.length === 0 && selectedOffers.length === 0;

  /**
   * Picking "Full wash — 20% off" and "Full wash" would bill the same
   * wash twice. Selecting one clears the other.
   */
   const offerForService = new Map(
    offers
      .filter((offer) => offer.basisServiceId)
      .map((offer) => [offer.basisServiceId!, offer])
  );

  function toggleOffer(offer: OfferOption) {
    setSelectedOffers((previous) =>
      previous.includes(offer.id)
        ? previous.filter((id) => id !== offer.id)
        : [...previous, offer.id]
    );
  }

  function toggleService(service: ServiceOption) {
    if (offerForService.has(service.id)) return;

    setSelectedServices((previous) =>
      previous.includes(service.id)
        ? previous.filter((id) => id !== service.id)
        : [...previous, service.id]
    );
  }

    useEffect(() => {
    setSelectedServices((previous) =>
      previous.filter((id) => !offerForService.has(id))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offers]);

    // Offers are public, so fetch them before the plate is known —
  // a customer who sees "40% off Full wash" while typing is the
  // whole point of running a promo.
  useEffect(() => {
    api
      .get<{ offers: OfferOption[] }>("/api/offers?scope=live")
      .then((data) => setOffers(data.offers))
      .catch(() => undefined);
  }, []);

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

    if (!job && nothingPicked) {
      return setError("Choose at least one service");
    }

    setError(null);
    setBusy(true);

    try {
      const data = await api.post<StkResponse>("/api/payments/stk", {
        plate: normalizePlate(plate),
        phone,
        jobId: job?.id ?? null,
        serviceIds: job ? null : selectedServices,
        offerIds: job ? null : selectedOffers,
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
    setSelectedServices([]);
    setSelectedOffers([]);
    setPaymentId(null);
    setResult(null);
    setError(null);
  }

  return (
    <main className="flex-1 bg-ink px-5 py-8 text-foam">
      <div className="mx-auto w-full max-w-md">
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

                        {headline && (
              <div className="mt-8 flex justify-center">
                <span className="offer-sticker max-w-60">
                  {headlinePercent > 0 ? (
                    <span className="text-2xl font-extrabold">
                      {Math.round(headlinePercent)}% off
                    </span>
                  ) : (
                    <span className="text-xl font-extrabold">
                      {formatKES(headline.price)}
                    </span>
                  )}

                  <span className="mt-1 text-sm font-bold uppercase tracking-wide">
                    {headlineService}
                  </span>

                  {offers.length > 1 && (
                    <span className="mt-1 text-[0.65rem] font-semibold uppercase tracking-widest opacity-70">
                      +{offers.length - 1} more offer
                      {offers.length > 2 ? "s" : ""}
                    </span>
                  )}
                </span>
              </div>
            )}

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

            <p className="mb-5 text-sm text-steel">
              No bill yet for this plate. Choose what was done — the
              attendant checks before you leave.
            </p>

            {/* Offers first: a discount buried under the full-price
                list isn't doing any selling */}
            {offers.length > 0 && (
              <div className="mb-6">
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-plate">
                  On offer
                </p>

                <ul className="space-y-2">
                  {offers.map((offer) => {
                    const isOn = selectedOffers.includes(offer.id);
                    const was = offer.basisService
                      ? Number(offer.basisService.price)
                      : null;
                    const saving = was ? was - Number(offer.price) : 0;

                    return (
                      <li key={offer.id}>
                        <button
                          type="button"
                          aria-pressed={isOn}
                          onClick={() => toggleOffer(offer)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-4 text-left transition ${
                            isOn
                              ? "border-plate bg-plate/15"
                              : "border-plate/40 bg-white/5"
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block font-semibold">
                              {offer.name}
                            </span>
                            {saving > 0 && (
                              <span className="block text-xs text-plate">
                                Save {formatKES(saving)}
                                {offer.discountPercent &&
                                  ` · ${Number(offer.discountPercent)}% off`}
                              </span>
                            )}
                          </span>

                          <span className="shrink-0 text-right">
                            {was !== null && (
                              <span className="block text-xs text-steel line-through">
                                {formatKES(was)}
                              </span>
                            )}
                            <span className="block font-bold">
                              {formatKES(offer.price)}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Services */}
            {offers.length > 0 && (
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-steel">
                All services
              </p>
            )}

            <ul className="space-y-2">
                         {services.map((service) => {
                const isOn = selectedServices.includes(service.id);
                const offer = offerForService.get(service.id);

                return (
                  <li key={service.id}>
                    <button
                      type="button"
                      aria-pressed={isOn}
                      disabled={Boolean(offer)}
                      onClick={() => toggleService(service)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-4 text-left transition ${
                        isOn
                          ? "border-rinse bg-rinse/15"
                          : "border-white/10 bg-white/5"
                      } ${offer ? "opacity-45" : ""}`}
                    >
                      <span className="min-w-0">
                        <span className="block font-semibold">
                          {service.name}
                        </span>
                        {offer ? (
                          <span className="block text-xs font-semibold text-plate">
                            On offer above — {formatKES(offer.price)}
                          </span>
                        ) : (
                          service.description && (
                            <span className="block text-xs text-steel">
                              {service.description}
                            </span>
                          )
                        )}
                      </span>
                      <span
                        className={`shrink-0 font-semibold ${
                          offer ? "line-through" : ""
                        }`}
                      >
                        {formatKES(service.price)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 border-t border-white/10 pt-3">
              {wouldHavePaid > 0 && (
                <div className="mb-1 flex items-center justify-between text-sm text-plate">
                  <span>You save</span>
                  <span>{formatKES(wouldHavePaid)}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-lg font-bold">
                <span>Total</span>
                <span>{formatKES(selectedTotal)}</span>
              </div>
            </div>

            <PhoneField phone={phone} setPhone={setPhone} />
            {error && <p className="mt-3 text-sm text-plate">{error}</p>}

            <button
              className="btn btn-primary mt-6 w-full"
              onClick={pay}
              disabled={busy || nothingPicked}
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
              Amount:{" "}
              <strong className="text-foam">{formatKES(amountDue)}</strong>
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
          <span className="shrink-0 font-semibold">
            {formatKES(item.price)}
          </span>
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