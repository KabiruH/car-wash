// app/api/dashboard/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import {
  endOfNairobiDay,
  money,
  startOfNairobiDay,
} from "@/lib/reports";

/**
 * GET /api/dashboard
 * Staff. The at-a-glance screen: what's happened today, what's in
 * the bay right now, and what needs someone's attention.
 *
 * Deliberately one round trip — the owner checks this on a phone in
 * traffic, and six sequential fetches on a 3G connection is a
 * spinner they'll learn to distrust.
 */

export async function GET() {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const dayStart = startOfNairobiDay();
  const dayEnd = endOfNairobiDay();
  const yesterdayStart = new Date(dayStart.getTime() - 24 * 60 * 60 * 1000);

  const today = { gte: dayStart, lte: dayEnd };

  const [
    todayPaid,
    todayByMethod,
    yesterdayPaid,
    todayJobs,
    inService,
    awaitingPayment,
    unpaidOlderThanHour,
    topServices,
    selfDeclared,
    corrected,
  ] = await Promise.all([
    // Money in today
    prisma.payment.aggregate({
      where: { status: "PAID", paidAt: today },
      _sum: { amount: true },
      _count: { _all: true },
    }),

    prisma.payment.groupBy({
      by: ["method"],
      where: { status: "PAID", paidAt: today },
      _sum: { amount: true },
      _count: { _all: true },
    }),

    // Same window yesterday, for a direction arrow
    prisma.payment.aggregate({
      where: {
        status: "PAID",
        paidAt: { gte: yesterdayStart, lt: dayStart },
      },
      _sum: { amount: true },
    }),

    prisma.job.count({
      where: { createdAt: today, status: { not: "CANCELLED" } },
    }),

    prisma.job.count({ where: { status: "IN_SERVICE" } }),
    prisma.job.count({ where: { status: "AWAITING_PAYMENT" } }),

    // The drive-off risk that payment-after-service creates:
    // washed, billed, nobody has paid, and it's been a while.
    prisma.job.findMany({
      where: {
        status: "AWAITING_PAYMENT",
        serviceEndedAt: { lt: new Date(Date.now() - 60 * 60 * 1000) },
      },
      orderBy: { serviceEndedAt: "asc" },
      take: 10,
      select: {
        id: true,
        jobNumber: true,
        serviceEndedAt: true,
        vehicle: { select: { plateNumber: true } },
        items: { select: { priceAtPurchase: true } },
        payments: { where: { status: "PAID" }, select: { amount: true } },
      },
    }),

    // What sells
    prisma.jobItem.groupBy({
      by: ["serviceId"],
      where: {
        serviceId: { not: null },
        job: { createdAt: today, status: { not: "CANCELLED" } },
      },
      _count: { _all: true },
      _sum: { priceAtPurchase: true },
      orderBy: { _count: { serviceId: "desc" } },
      take: 5,
    }),

    // Honesty of self-declaration — the metric the whole
    // customer-declares flow was designed to expose
    prisma.job.count({
      where: { createdAt: today, initiatedBy: "CUSTOMER" },
    }),

    prisma.job.count({
      where: {
        createdAt: today,
        initiatedBy: "CUSTOMER",
        hasStaffAdditions: true,
      },
    }),
  ]);

  // Resolve service names for the top-sellers list
  const serviceIds = topServices
    .map((entry) => entry.serviceId)
    .filter((id): id is string => id !== null);

  const services = serviceIds.length
    ? await prisma.service.findMany({
        where: { id: { in: serviceIds } },
        select: { id: true, name: true },
      })
    : [];

  const serviceName = new Map(services.map((s) => [s.id, s.name]));

  const methodTotals = Object.fromEntries(
    todayByMethod.map((entry) => [
      entry.method,
      { amount: money(entry._sum.amount), count: entry._count._all },
    ])
  );

  const todayTotal = Number(todayPaid._sum.amount ?? 0);
  const yesterdayTotal = Number(yesterdayPaid._sum.amount ?? 0);

  return NextResponse.json({
    today: {
      revenue: money(todayTotal),
      transactions: todayPaid._count._all,
      jobs: todayJobs,
      mpesa: methodTotals.MPESA ?? { amount: "0.00", count: 0 },
      cash: methodTotals.CASH ?? { amount: "0.00", count: 0 },
      // null rather than a fake 100% when yesterday was zero
      changeVsYesterday:
        yesterdayTotal > 0
          ? (((todayTotal - yesterdayTotal) / yesterdayTotal) * 100).toFixed(1)
          : null,
    },

    queue: {
      inService,
      awaitingPayment,
    },

    alerts: {
      unpaidOverAnHour: unpaidOlderThanHour.map((job) => {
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
          serviceEndedAt: job.serviceEndedAt,
          balance: money(total - paid),
        };
      }),
    },

    topServices: topServices.map((entry) => ({
      serviceId: entry.serviceId,
      name: entry.serviceId
        ? serviceName.get(entry.serviceId) ?? "Removed service"
        : "Offer",
      count: entry._count._all,
      revenue: money(entry._sum.priceAtPurchase),
    })),

    selfDeclaration: {
      total: selfDeclared,
      corrected,
      // What share of self-declared jobs needed staff to add work
      correctionRate:
        selfDeclared > 0
          ? ((corrected / selfDeclared) * 100).toFixed(1)
          : null,
    },
  });
}