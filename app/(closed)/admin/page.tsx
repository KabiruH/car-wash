// app/admin/page.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { formatKES, elapsed } from "@/lib/format";

/**
 * The owner's screen. Checked from a phone, often in traffic, so
 * it's one request and the numbers that matter sit at the top.
 */

type Dashboard = {
  today: {
    revenue: string;
    transactions: number;
    jobs: number;
    mpesa: { amount: string; count: number };
    cash: { amount: string; count: number };
    changeVsYesterday: string | null;
  };
  queue: { inService: number; awaitingPayment: number };
  alerts: {
    unpaidOverAnHour: {
      jobId: string;
      jobNumber: string;
      plateNumber: string;
      serviceEndedAt: string | null;
      balance: string;
    }[];
  };
  topServices: {
    serviceId: string | null;
    name: string;
    count: number;
    revenue: string;
  }[];
  selfDeclaration: {
    total: number;
    corrected: number;
    correctionRate: string | null;
  };
};

const REFRESH_MS = 30_000;

export default function AdminDashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setData(await api.get<Dashboard>("/api/dashboard"));
    } catch {
      // Leave the last good numbers on screen rather than blanking
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (loading && !data) {
    return <p className="py-16 text-center text-deep/50">Loading…</p>;
  }

  if (!data) {
    return (
      <p className="py-16 text-center text-deep/60">
        Couldn&apos;t load the dashboard.
      </p>
    );
  }

  const change = data.today.changeVsYesterday;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl">Today</h1>
        <p className="text-sm text-deep/60">
          {data.today.jobs} car{data.today.jobs === 1 ? "" : "s"} ·{" "}
          {data.today.transactions} payment
          {data.today.transactions === 1 ? "" : "s"}
        </p>
      </div>

      {/* Money */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat
          label="Revenue today"
          value={formatKES(data.today.revenue)}
          hint={
            change === null
              ? "No figure for yesterday"
              : `${Number(change) >= 0 ? "+" : ""}${change}% vs yesterday`
          }
          emphasis
        />
        <Stat
          label="M-Pesa"
          value={formatKES(data.today.mpesa.amount)}
          hint={`${data.today.mpesa.count} payment${
            data.today.mpesa.count === 1 ? "" : "s"
          }`}
        />
        <Stat
          label="Cash"
          value={formatKES(data.today.cash.amount)}
          hint={`${data.today.cash.count} payment${
            data.today.cash.count === 1 ? "" : "s"
          }`}
        />
      </div>

      {/* Queue */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="In the bay" value={String(data.queue.inService)} />
        <Stat
          label="Awaiting payment"
          value={String(data.queue.awaitingPayment)}
        />
      </div>

      {/* Unpaid over an hour — the drive-off risk */}
      {data.alerts.unpaidOverAnHour.length > 0 && (
        <section className="rounded-2xl border-2 border-plate bg-plate/15 p-4">
          <h2 className="font-bold">Washed over an hour ago, not paid</h2>
          <p className="mt-1 text-sm text-deep/70">
            Chase these before they leave, or write them off.
          </p>

          <ul className="mt-3 divide-y divide-ink/10">
            {data.alerts.unpaidOverAnHour.map((job) => (
              <li
                key={job.jobId}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="flex items-center gap-2">
                  <span className="plate plate-sm">{job.plateNumber}</span>
                  {job.serviceEndedAt && (
                    <span className="text-xs text-deep/60">
                      {elapsed(job.serviceEndedAt)} ago
                    </span>
                  )}
                </span>
                <span className="font-semibold">{formatKES(job.balance)}</span>
              </li>
            ))}
          </ul>

          <Link
            href="/queue"
            className="mt-3 inline-block text-sm font-semibold underline"
          >
            Open the queue
          </Link>
        </section>
      )}

      {/* Top services */}
      {data.topServices.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-deep/60">
            Complete transactions today
          </h2>
          <ul className="divide-y divide-steel/25 overflow-hidden rounded-2xl border border-steel/30 bg-white">
            {data.topServices.map((service, index) => (
              <li
                key={service.serviceId ?? index}
                className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <span>
                  <span className="font-semibold">{service.name}</span>
                  <span className="ml-2 text-deep/60">×{service.count}</span>
                </span>
                <span className="font-semibold tabular-nums">
                  {formatKES(service.revenue)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Self-declaration honesty */}
      {data.selfDeclaration.total > 0 && (
        <section className="rounded-2xl border border-steel/30 bg-white p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-deep/60">
            Self-declared jobs today
          </h2>
          <p className="mt-2 text-lg">
            <strong>{data.selfDeclaration.total}</strong> customers chose
            their own services;{" "}
            <strong>{data.selfDeclaration.corrected}</strong> needed
            correcting
            {data.selfDeclaration.correctionRate &&
              ` (${data.selfDeclaration.correctionRate}%)`}
            .
          </p>
          <p className="mt-2 text-sm text-deep/60">
            A high rate usually means the service list is confusing, not
            that customers are dishonest.
          </p>
        </section>
      )}
    </div>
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
      <p className="mt-2 font-display text-2xl font-extrabold">{value}</p>
      {hint && (
        <p className={`mt-1 text-xs ${emphasis ? "text-steel" : "text-deep/60"}`}>
          {hint}
        </p>
      )}
    </div>
  );
}