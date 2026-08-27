// app/(closed)/transactions/page.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatKES, formatTime, elapsed } from "@/lib/format";
import type { Job, PaymentMethod, SessionUser } from "@/lib/types";

/**
 * Two questions, one screen:
 *   Settled  — what money came in, filterable and exportable
 *   Unpaid   — what was washed and never paid for
 *
 * The second tab exists because payment-after-service means some
 * cars leave without paying, and those jobs sit in AWAITING_PAYMENT
 * forever unless someone closes them. Writing one off is a recorded
 * loss, not a delete — the owner needs to see the number.
 */

type Tab = "settled" | "unpaid";

type Transaction = {
  id: string;
  method: PaymentMethod;
  amount: string;
  status: string;
  mpesaReceiptNumber: string | null;
  phoneNumber: string | null;
  paidAt: string | null;
  createdAt: string;
  isTopUp: boolean;
  recordedBy: { id: string; name: string } | null;
  jobNumber: string;
  plateNumber: string;
  services: string[];
  receiptNumber: string | null;
};

type Summary = {
  matched: number;
  totalPaid: string;
  mpesa: { amount: string; count: number };
  cash: { amount: string; count: number };
};

const STALE_HOURS = 3;

export default function TransactionsPage() {
  const [tab, setTab] = useState<Tab>("settled");
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    api
      .get<SessionUser>("/api/auth/me")
      .then(setUser)
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl">Transactions</h1>
        <p className="text-sm text-deep/60">
          Money received, and washes still waiting on it.
        </p>
      </div>

      <div className="flex gap-2 border-b border-steel/30">
        <TabButton active={tab === "settled"} onClick={() => setTab("settled")}>
          Settled
        </TabButton>
        <TabButton active={tab === "unpaid"} onClick={() => setTab("unpaid")}>
          Unpaid over {STALE_HOURS}h
        </TabButton>
      </div>

      {tab === "settled" ? (
        <SettledTab />
      ) : (
        <UnpaidTab isAdmin={user?.role === "ADMIN"} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Settled
// ─────────────────────────────────────────────────────────

function SettledTab() {
  const [rows, setRows] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [method, setMethod] = useState("");
  const [query, setQuery] = useState("");

  const params = useCallback(() => {
    const search = new URLSearchParams();
    if (from) search.set("from", from);
    if (to) search.set("to", to);
    if (method) search.set("method", method);
    if (query.trim()) search.set("q", query.trim());
    return search;
  }, [from, to, method, query]);

  const load = useCallback(
    async (append = false) => {
      setLoading(true);
      try {
        const search = params();
        if (append && cursor) search.set("cursor", cursor);

        const data = await api.get<{
          transactions: Transaction[];
          nextCursor: string | null;
          summary: Summary;
        }>(`/api/transactions?${search.toString()}`);

        setRows((previous) =>
          append ? [...previous, ...data.transactions] : data.transactions
        );
        setSummary(data.summary);
        setCursor(data.nextCursor);
      } catch {
        // Keep whatever is on screen rather than blanking it
      } finally {
        setLoading(false);
      }
    },
    [params, cursor]
  );

  // Filters are applied on submit, not on every keystroke — each
  // query is a round trip to a distant database
  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyFilters() {
    setCursor(null);
    load(false);
  }

  function clearFilters() {
    setFrom("");
    setTo("");
    setMethod("");
    setQuery("");
    setCursor(null);
    setTimeout(() => load(false), 0);
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="rounded-2xl border border-steel/30 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From">
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="w-full rounded-lg border-2 border-steel/30 px-3 py-2"
            />
          </Field>

          <Field label="To">
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="w-full rounded-lg border-2 border-steel/30 px-3 py-2"
            />
          </Field>

          <Field label="Method">
            <select
              value={method}
              onChange={(event) => setMethod(event.target.value)}
              className="w-full rounded-lg border-2 border-steel/30 bg-white px-3 py-2"
            >
              <option value="">All</option>
              <option value="MPESA">M-Pesa</option>
              <option value="CASH">Cash</option>
            </select>
          </Field>

          <Field label="Search">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && applyFilters()}
              placeholder="Plate, job no. or M-Pesa code"
              className="w-full rounded-lg border-2 border-steel/30 px-3 py-2"
            />
          </Field>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn btn-primary min-h-10!" onClick={applyFilters}>
            Apply
          </button>
          <button
            onClick={clearFilters}
            className="min-h-10 rounded-lg border-2 border-deep/20 px-4 text-sm font-semibold text-deep"
          >
            Clear
          </button>
          <a
            href={`/api/transactions/export?${params().toString()}`}
            className="min-h-10 rounded-lg border-2 border-deep/20 px-4 py-2 text-sm font-semibold text-deep"
          >
            Download CSV
          </a>
        </div>
      </div>

      {/* Summary across the whole filtered set, not just this page */}
      {summary && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Total received" value={formatKES(summary.totalPaid)} emphasis />
          <Stat
            label="M-Pesa"
            value={formatKES(summary.mpesa.amount)}
            hint={`${summary.mpesa.count} payments`}
          />
          <Stat
            label="Cash"
            value={formatKES(summary.cash.amount)}
            hint={`${summary.cash.count} payments`}
          />
        </div>
      )}

      {/* Rows */}
      {rows.length === 0 && !loading ? (
        <Empty
          title="No transactions"
          body="Nothing matches those filters."
        />
      ) : (
        <ul className="divide-y divide-steel/25 overflow-hidden rounded-2xl border border-steel/30 bg-white">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="plate plate-sm">{row.plateNumber}</span>
                  <span className="font-mono text-xs text-deep/60">
                    {row.jobNumber}
                  </span>
                  {row.isTopUp && (
                    <span className="rounded-full bg-rinse/20 px-2 py-0.5 text-xs font-semibold">
                      Top-up
                    </span>
                  )}
                </div>

                <p className="mt-1 text-sm text-deep/70">
                  {row.services.join(", ") || "—"}
                </p>

                <p className="mt-1 text-xs text-deep/50">
                  {row.paidAt ? formatTime(row.paidAt) : "—"}
                  {" · "}
                  {row.method === "MPESA" ? "M-Pesa" : "Cash"}
                  {row.mpesaReceiptNumber && ` · ${row.mpesaReceiptNumber}`}
                  {row.recordedBy && ` · ${row.recordedBy.name}`}
                </p>
              </div>

              <div className="text-right">
                <p className="font-bold tabular-nums">{formatKES(row.amount)}</p>
                {row.receiptNumber && (
                  <a
                    href={`/receipt/${row.receiptNumber}`}
                    className="text-xs text-deep/60 underline"
                  >
                    Receipt
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {cursor && (
        <button
          onClick={() => load(true)}
          disabled={loading}
          className="w-full rounded-xl border-2 border-deep/20 py-3 text-sm font-semibold text-deep"
        >
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Unpaid
// ─────────────────────────────────────────────────────────

function UnpaidTab({ isAdmin }: { isAdmin: boolean }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<{ jobs: Job[] }>(
        `/api/jobs?status=stale&hours=${STALE_HOURS}`
      );
      setJobs(data.jobs);
    } catch {
      setError("Couldn't load unpaid jobs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function writeOff(jobId: string) {
    setError(null);
    setBusy(true);
    try {
      await api.patch(`/api/jobs/${jobId}`, {
        action: "WRITE_OFF",
        reason: reason.trim(),
      });
      setOpenId(null);
      setReason("");
      load();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "Couldn't write it off"
      );
    } finally {
      setBusy(false);
    }
  }

  const total = jobs.reduce((sum, job) => sum + Number(job.balance), 0);

  if (loading && jobs.length === 0) {
    return <p className="py-12 text-center text-deep/50">Loading…</p>;
  }

  if (jobs.length === 0) {
    return (
      <Empty
        title="Nothing outstanding"
        body={`Every wash from the last ${STALE_HOURS} hours has been paid for.`}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border-2 border-plate bg-plate/15 p-4">
        <p className="font-bold">
          {jobs.length} unpaid · {formatKES(total)} outstanding
        </p>
        <p className="mt-1 text-sm text-deep/70">
          {isAdmin
            ? "Chase the customer, or write it off as a recorded loss."
            : "Only the owner can write these off."}
        </p>
      </div>

      {error && <p className="text-sm font-medium text-red-700">{error}</p>}

      <ul className="space-y-3">
        {jobs.map((job) => (
          <li
            key={job.id}
            className="rounded-2xl border border-steel/30 bg-white p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-3">
                  <span className="plate plate-sm">{job.plateNumber}</span>
                  <span className="font-mono text-xs text-deep/60">
                    {job.jobNumber}
                  </span>
                </div>

                <p className="mt-2 text-sm text-deep/70">
                  {job.items.map((item) => item.name).join(", ")}
                </p>

                <p className="mt-1 text-xs text-deep/50">
                  Washed {elapsed(job.serviceEndedAt ?? job.createdAt)} ago
                  {job.customerPhone && ` · ${job.customerPhone}`}
                  {job.initiatedBy === "CUSTOMER" && " · self-declared"}
                </p>
              </div>

              <div className="text-right">
                <p className="text-lg font-bold">{formatKES(job.balance)}</p>
                {Number(job.paid) > 0 && (
                  <p className="text-xs text-deep/60">
                    {formatKES(job.paid)} of {formatKES(job.total)} paid
                  </p>
                )}
              </div>
            </div>

            {isAdmin && (
              <div className="mt-3">
                {openId === job.id ? (
                  <div className="rounded-xl border border-steel/30 bg-foam p-3">
                    <p className="mb-2 text-sm font-semibold">
                      Write off {formatKES(job.balance)}?
                    </p>
                    <p className="mb-2 text-xs text-deep/60">
                      The wash happened and the money didn&apos;t. Recorded
                      against your name and shown in reports.
                    </p>

                    <input
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      placeholder="Reason — e.g. drove off before paying"
                      className="w-full rounded-lg border-2 border-steel/30 px-3 py-3"
                    />

                    <div className="mt-3 flex gap-2">
                      <button
                        className="btn btn-primary !min-h-10 flex-1"
                        onClick={() => writeOff(job.id)}
                        disabled={busy || !reason.trim()}
                      >
                        {busy ? "Saving…" : "Confirm"}
                      </button>
                      <button
                        onClick={() => {
                          setOpenId(null);
                          setReason("");
                        }}
                        className="min-h-10 rounded-lg border-2 border-deep/20 px-4 text-sm font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setOpenId(job.id)}
                    className="min-h-11 rounded-lg border-2 border-deep/20 px-4 text-sm font-semibold text-deep"
                  >
                    Write off
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Bits
// ─────────────────────────────────────────────────────────

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`-mb-px border-b-2 px-4 py-3 text-sm font-semibold transition ${
        active
          ? "border-rinse text-ink"
          : "border-transparent text-deep/60 hover:text-deep"
      }`}
    >
      {children}
    </button>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
        {label}
      </span>
      {children}
    </label>
  );
}

function Stat({
  label,
  value,
  hint,
  emphasis,
}: {
  label: string;
  value: string;
  hint?: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${
        emphasis
          ? "border-transparent bg-ink text-foam"
          : "border-steel/30 bg-white"
      }`}
    >
      <p
        className={`text-xs font-semibold uppercase tracking-wider ${
          emphasis ? "text-steel" : "text-deep/60"
        }`}
      >
        {label}
      </p>
      <p className="mt-2 font-display text-xl font-extrabold">{value}</p>
      {hint && (
        <p className={`mt-1 text-xs ${emphasis ? "text-steel" : "text-deep/60"}`}>
          {hint}
        </p>
      )}
    </div>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-steel/40 py-16 text-center">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm text-deep/60">{body}</p>
    </div>
  );
}