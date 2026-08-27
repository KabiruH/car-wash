// app/(closed)/admin/page.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { formatKES, elapsed } from "@/lib/format";
import {
  Donut,
  HorizontalBars,
  HourStrip,
  PALETTE,
  StackedBars,
} from "@/components/charts";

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
    liveCount: number;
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
  mix: {
    id: string;
    name: string;
    kind: "SERVICE" | "OFFER";
    count: number;
    revenue: string;
  }[];
  offers: {
    cars: number;
    withExtras: number;
    attachRate: string | null;
    shareOfCars: string | null;
    revenue: string;
    extraRevenue: string;
    breakdown: { id: string; name: string; count: number; revenue: string }[];
    liveCount: number;
  };
  selfDeclaration: {
    total: number;
    corrected: number;
    correctionRate: string | null;
  };
  week: {
    date: string;
    mpesa: string;
    cash: string;
    total: string;
    cars: number;
    offerCars: number;
  }[];
  weekOffers: {
    cars: number;
    offerCars: number;
    shareOfCars: string | null;
  };
  hourly: { hour: number; count: number }[];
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

  const weekTotal = data.week.reduce((sum, day) => sum + Number(day.total), 0);
  const weekMpesa = data.week.reduce((sum, day) => sum + Number(day.mpesa), 0);
  const weekCash = data.week.reduce((sum, day) => sum + Number(day.cash), 0);

    const runningOffers = data.offers.liveCount > 0 || data.offers.cars > 0;
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl">Today</h1>
        <p className="text-sm text-deep/60">
          {data.today.jobs} car{data.today.jobs === 1 ? "" : "s"} ·{" "}
          {data.today.transactions} payment
          {data.today.transactions === 1 ? "" : "s"}
        </p>
      </header>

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
          label="In the bay"
          value={String(data.queue.inService)}
          hint="being washed now"
        />
        <Stat
          label="Awaiting payment"
          value={String(data.queue.awaitingPayment)}
          hint="washed, not settled"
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

      {/* Week at a glance */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Last 7 days" hint={`${formatKES(weekTotal)} collected`}>
          <StackedBars
            data={data.week.map((day) => ({
              label: new Date(day.date).toLocaleDateString("en-GB", {
                weekday: "short",
              }),
              segments: [
                { value: Number(day.mpesa), color: PALETTE.rinse },
                { value: Number(day.cash), color: PALETTE.plate },
              ],
            }))}
          />

          <div className="mt-4 flex gap-4 text-xs">
            <Legend color={PALETTE.rinse} label="M-Pesa" />
            <Legend color={PALETTE.plate} label="Cash" />
          </div>
        </Panel>

        {/*
          The cash share is the number that matters operationally:
          how much money is physically in a drawer rather than
          reconciled automatically.
        */}
        <Panel title="How customers pay" hint="last 7 days">
          <Donut
            segments={[
              { label: "M-Pesa", value: weekMpesa, color: PALETTE.rinse },
              { label: "Cash", value: weekCash, color: PALETTE.plate },
            ]}
            centreLabel="Cash to reconcile"
            centreValue={formatKES(weekCash)}
          />
        </Panel>
      </div>

      {/* ── Offers ─────────────────────────────────────── */}
      {runningOffers && (
        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">

                {data.offers.liveCount > 0 && data.offers.cars === 0 && (
      <p className="rounded-xl bg-plate/20 px-4 py-3 text-sm">
        {data.offers.liveCount} offer
        {data.offers.liveCount === 1 ? " is" : "s are"} running, but no
        car has taken one today.
      </p>
    )}

            <Stat
              label="Took an offer"
              value={String(data.offers.cars)}
              hint={
                data.offers.shareOfCars
                  ? `${data.offers.shareOfCars}% of today's cars`
                  : "no cars yet"
              }
            />
            <Stat
              label="Added something else"
              value={String(data.offers.withExtras)}
              hint={
                data.offers.attachRate
                  ? `${data.offers.attachRate}% of offer customers`
                  : "—"
              }
            />
            <Stat
              label="Offer sales"
              value={formatKES(data.offers.revenue)}
              hint="discounted lines"
            />
            {/*
              The number that decides whether a promo is working: what
              offer customers spent BEYOND the discounted item. A
              discount that pulls in nothing extra is just a price cut.
            */}
            <Stat
              label="Extra spend"
              value={formatKES(data.offers.extraRevenue)}
              hint="on top of the offer"
              emphasis
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {data.offers.breakdown.length > 0 && (
              <Panel title="Which offers are moving" hint="today">
                <HorizontalBars
                  data={data.offers.breakdown.map((offer) => ({
                    label: offer.name,
                    value: Number(offer.revenue),
                    display: formatKES(offer.revenue),
                    meta: `×${offer.count}`,
                  }))}
                />
              </Panel>
            )}

            <Panel
              title="Offer takeup"
              hint={
                data.weekOffers.shareOfCars
                  ? `${data.weekOffers.shareOfCars}% of cars this week`
                  : "last 7 days"
              }
            >
              <StackedBars
                data={data.week.map((day) => ({
                  label: new Date(day.date).toLocaleDateString("en-GB", {
                    weekday: "short",
                  }),
                  segments: [
                    { value: day.offerCars, color: PALETTE.plate },
                    {
                      value: Math.max(day.cars - day.offerCars, 0),
                      color: PALETTE.steel,
                    },
                  ],
                }))}
              />

              <div className="mt-4 flex gap-4 text-xs">
                <Legend color={PALETTE.plate} label="Took an offer" />
                <Legend color={PALETTE.steel} label="Full price" />
              </div>
            </Panel>
          </div>
        </section>
      )}

      {/* Service and offer mix, plus traffic */}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.mix.length > 0 && (
          <Panel title="Selling today" hint="services and offers">
            <HorizontalBars
              data={data.mix.map((entry) => ({
                label: entry.name,
                value: Number(entry.revenue),
                display: formatKES(entry.revenue),
                meta:
                  entry.kind === "OFFER"
                    ? `×${entry.count} · offer`
                    : `×${entry.count}`,
              }))}
            />
          </Panel>
        )}

        <Panel title="When cars arrive" hint="last 7 days">
          <HourStrip data={data.hourly} />
          <p className="mt-3 text-xs text-deep/60">
            Useful for deciding when to have extra hands on.
          </p>
        </Panel>
      </div>

      {/* Self-declaration honesty */}
      {data.selfDeclaration.total > 0 && (
        <Panel title="Self-declared jobs today">
          <p className="text-lg">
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
        </Panel>
      )}
    </div>
  );
}

function Panel({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-steel/30 bg-white p-4">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-deep/60">
          {title}
        </h2>
        {hint && <span className="text-xs text-deep/50">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-deep/60">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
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
      <p className="mt-2 font-display text-2xl font-extrabold tabular-nums">
        {value}
      </p>
      {hint && (
        <p
          className={`mt-1 text-xs ${emphasis ? "text-steel" : "text-deep/60"}`}
        >
          {hint}
        </p>
      )}
    </div>
  );
}