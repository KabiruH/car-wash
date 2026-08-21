// app/api/reports/revenue/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import {
  bucketKey,
  emptyBuckets,
  money,
  resolveRange,
  type Granularity,
} from "@/lib/reports";

/**
 * GET /api/reports/revenue?period=month&granularity=day
 *   or ?from=2026-08-01&to=2026-08-31
 *
 * Admin only — this is the owner's view of the business, not the
 * cashier's view of the till.
 *
 * Returns one row per bucket including empty ones, split by method.
 */

const GRANULARITIES = ["day", "week", "month"] as const;

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const range = resolveRange(searchParams);

  const requested = searchParams.get("granularity");
  const granularity: Granularity = GRANULARITIES.includes(
    requested as Granularity
  )
    ? (requested as Granularity)
    : "day";

  // Fetch the raw payments and bucket in JS. MySQL date grouping
  // would run in the server's timezone, not Nairobi's, and a
  // three-hour skew silently misfiles every evening payment.
  const payments = await prisma.payment.findMany({
    where: {
      status: "PAID",
      paidAt: { gte: range.from, lte: range.to },
    },
    select: { amount: true, method: true, paidAt: true },
  });

  type Bucket = {
    mpesa: number;
    cash: number;
    total: number;
    transactions: number;
  };

  const buckets = new Map<string, Bucket>();

  for (const key of emptyBuckets(range, granularity)) {
    buckets.set(key, { mpesa: 0, cash: 0, total: 0, transactions: 0 });
  }

  for (const payment of payments) {
    if (!payment.paidAt) continue;

    const key = bucketKey(payment.paidAt, granularity);
    const bucket = buckets.get(key) ?? {
      mpesa: 0,
      cash: 0,
      total: 0,
      transactions: 0,
    };

    const amount = Number(payment.amount);

    if (payment.method === "MPESA") bucket.mpesa += amount;
    else bucket.cash += amount;

    bucket.total += amount;
    bucket.transactions += 1;

    buckets.set(key, bucket);
  }

  const series = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, bucket]) => ({
      period,
      mpesa: money(bucket.mpesa),
      cash: money(bucket.cash),
      total: money(bucket.total),
      transactions: bucket.transactions,
    }));

  // Job counts alongside revenue — the owner's real question is
  // usually "more cars, or just pricier washes?"
  const jobCount = await prisma.job.count({
    where: {
      createdAt: { gte: range.from, lte: range.to },
      status: { not: "CANCELLED" },
    },
  });

  const grandTotal = series.reduce((sum, row) => sum + Number(row.total), 0);
  const transactions = series.reduce((sum, row) => sum + row.transactions, 0);

  return NextResponse.json({
    range: { from: range.from, to: range.to, label: range.label },
    granularity,
    series,
    totals: {
      revenue: money(grandTotal),
      transactions,
      jobs: jobCount,
      averagePerJob: jobCount > 0 ? money(grandTotal / jobCount) : "0.00",
      mpesa: money(series.reduce((sum, row) => sum + Number(row.mpesa), 0)),
      cash: money(series.reduce((sum, row) => sum + Number(row.cash), 0)),
    },
  });
}