// app/api/reports/summary/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { money, resolveRange } from "@/lib/reports";

/**
 * GET /api/reports/summary?period=month
 * Admin only.
 *
 * The printable end-of-period page: totals, method split, who
 * handled the cash, and what's still owed. Designed to be the one
 * report the owner actually reads.
 */

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const range = resolveRange(searchParams);

  const paidWindow = {
    status: "PAID" as const,
    paidAt: { gte: range.from, lte: range.to },
  };

  const jobWindow = {
    createdAt: { gte: range.from, lte: range.to },
  };

  const [
    collected,
    byMethod,
    byCashier,
    jobsTotal,
    jobsCancelled,
    jobsByInitiator,
    outstanding,
    failedAttempts,
    busiest,
  ] = await Promise.all([
    prisma.payment.aggregate({
      where: paidWindow,
      _sum: { amount: true },
      _count: { _all: true },
    }),

    prisma.payment.groupBy({
      by: ["method"],
      where: paidWindow,
      _sum: { amount: true },
      _count: { _all: true },
    }),

    // Cash accountability — every cash payment carries the cashier
    prisma.payment.groupBy({
      by: ["recordedById"],
      where: { ...paidWindow, method: "CASH" },
      _sum: { amount: true },
      _count: { _all: true },
    }),

    prisma.job.count({
      where: { ...jobWindow, status: { not: "CANCELLED" } },
    }),

    prisma.job.count({ where: { ...jobWindow, status: "CANCELLED" } }),

    prisma.job.groupBy({
      by: ["initiatedBy"],
      where: { ...jobWindow, status: { not: "CANCELLED" } },
      _count: { _all: true },
    }),

    // Washed but not settled — the revenue leak
    prisma.job.findMany({
      where: { ...jobWindow, status: "AWAITING_PAYMENT" },
      select: {
        id: true,
        jobNumber: true,
        createdAt: true,
        vehicle: { select: { plateNumber: true } },
        items: { select: { priceAtPurchase: true } },
        payments: { where: { status: "PAID" }, select: { amount: true } },
      },
    }),

    // Abandoned STK pushes: high numbers mean customers are
    // struggling with the flow, not that they're dishonest
    prisma.payment.groupBy({
      by: ["status"],
      where: {
        method: "MPESA",
        status: { in: ["FAILED", "CANCELLED"] },
        createdAt: { gte: range.from, lte: range.to },
      },
      _count: { _all: true },
    }),

    prisma.job.findMany({
      where: { ...jobWindow, status: { not: "CANCELLED" } },
      select: { createdAt: true },
    }),
  ]);

  // Which hour of the day is busiest, in Nairobi terms
  const hourCounts = new Array(24).fill(0) as number[];
  for (const job of busiest) {
    const nairobiHour = new Date(
      job.createdAt.getTime() + 3 * 60 * 60 * 1000
    ).getUTCHours();
    hourCounts[nairobiHour] += 1;
  }

  const peakHour = hourCounts.indexOf(Math.max(...hourCounts));

  const cashierIds = byCashier
    .map((row) => row.recordedById)
    .filter((id): id is string => id !== null);

  const cashiers = cashierIds.length
    ? await prisma.user.findMany({
        where: { id: { in: cashierIds } },
        select: { id: true, name: true },
      })
    : [];

  const cashierName = new Map(cashiers.map((user) => [user.id, user.name]));

  const methodTotals = Object.fromEntries(
    byMethod.map((row) => [
      row.method,
      { amount: money(row._sum.amount), count: row._count._all },
    ])
  );

  const outstandingRows = outstanding.map((job) => {
    const total = job.items.reduce(
      (sum, item) => sum + Number(item.priceAtPurchase),
      0
    );
    const paid = job.payments.reduce(
      (sum, payment) => sum + Number(payment.amount),
      0
    );

    return {
      jobId: job.id,
      jobNumber: job.jobNumber,
      plateNumber: job.vehicle.plateNumber,
      createdAt: job.createdAt,
      balance: total - paid,
    };
  });

  const outstandingTotal = outstandingRows.reduce(
    (sum, row) => sum + row.balance,
    0
  );

  const initiatorCounts = Object.fromEntries(
    jobsByInitiator.map((row) => [row.initiatedBy, row._count._all])
  );

  const failedCounts = Object.fromEntries(
    failedAttempts.map((row) => [row.status, row._count._all])
  );

  const revenue = Number(collected._sum.amount ?? 0);

  return NextResponse.json({
    range: { from: range.from, to: range.to, label: range.label },

    revenue: {
      collected: money(revenue),
      transactions: collected._count._all,
      mpesa: methodTotals.MPESA ?? { amount: "0.00", count: 0 },
      cash: methodTotals.CASH ?? { amount: "0.00", count: 0 },
    },

    jobs: {
      completed: jobsTotal,
      cancelled: jobsCancelled,
      staffLogged: initiatorCounts.STAFF ?? 0,
      selfDeclared: initiatorCounts.CUSTOMER ?? 0,
      averageValue: jobsTotal > 0 ? money(revenue / jobsTotal) : "0.00",
      peakHour: busiest.length > 0 ? `${String(peakHour).padStart(2, "0")}:00` : null,
    },

    cashHandling: byCashier.map((row) => ({
      cashierId: row.recordedById,
      name: row.recordedById
        ? cashierName.get(row.recordedById) ?? "Removed user"
        : "Unattributed",
      amount: money(row._sum.amount),
      count: row._count._all,
    })),

    outstanding: {
      count: outstandingRows.length,
      total: money(outstandingTotal),
      jobs: outstandingRows
        .sort((a, b) => b.balance - a.balance)
        .slice(0, 20)
        .map((row) => ({ ...row, balance: money(row.balance) })),
    },

    mpesaHealth: {
      failed: failedCounts.FAILED ?? 0,
      cancelledByCustomer: failedCounts.CANCELLED ?? 0,
      succeeded: methodTotals.MPESA?.count ?? 0,
    },
  });
}