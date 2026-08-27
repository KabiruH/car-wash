// app/api/dashboard/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { liveOfferWhere } from "@/lib/offers";
import {
  endOfNairobiDay,
  money,
  nairobiDateKey,
  startOfNairobiDay,
} from "@/lib/reports";

/**
 * GET /api/dashboard
 * Staff. The at-a-glance screen: what's happened today, what's in
 * the bay right now, and what needs someone's attention.
 *
 * One round trip — the owner checks this on a phone in traffic, and
 * six sequential fetches on a 3G connection is a spinner they'll
 * learn to distrust.
 *
 * Week-long queries sit LAST in the Promise.all so adding another
 * later can't silently shift the destructuring.
 */

export async function GET() {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const dayStart = startOfNairobiDay();
  const dayEnd = endOfNairobiDay();
  const yesterdayStart = new Date(dayStart.getTime() - 24 * 60 * 60 * 1000);
  const weekStart = startOfNairobiDay(
    new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)
  );

  const today = { gte: dayStart, lte: dayEnd };

  const [
    todayPaid,
    todayByMethod,
    yesterdayPaid,
    inService,
    awaitingPayment,
    unpaidOlderThanHour,
    selfDeclared,
    corrected,
    todayJobs,
    weekPayments,
    weekJobs,
    liveOfferCount,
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

    prisma.job.findMany({
      where: { createdAt: today, status: { not: "CANCELLED" } },
      select: {
        id: true,
        items: {
          select: {
            priceAtPurchase: true,
            service: { select: { id: true, name: true } },
            offer: { select: { id: true, name: true } },
          },
        },
      },
    }),

    // ── Week-long queries, for the charts ────────────────

    prisma.payment.findMany({
      where: { status: "PAID", paidAt: { gte: weekStart, lte: dayEnd } },
      select: { amount: true, method: true, paidAt: true },
    }),

    // Arrivals and offer takeup over the week
    prisma.job.findMany({
      where: {
        createdAt: { gte: weekStart, lte: dayEnd },
        status: { not: "CANCELLED" },
      },
      select: {
        createdAt: true,
        items: { select: { offerId: true } },
      },
    }),

    prisma.offer.count({ where: liveOfferWhere() }),
  ]);

  const methodTotals = Object.fromEntries(
    todayByMethod.map((entry) => [
      entry.method,
      { amount: money(entry._sum.amount), count: entry._count._all },
    ])
  );

  const todayTotal = Number(todayPaid._sum.amount ?? 0);
  const yesterdayTotal = Number(yesterdayPaid._sum.amount ?? 0);

  // ── Today's mix, services and offers together ─────────
  type MixEntry = {
    id: string;
    name: string;
    kind: "SERVICE" | "OFFER";
    count: number;
    revenue: number;
  };

  const mix = new Map<string, MixEntry>();

  // ── Offer analytics ───────────────────────────────────
  let offerJobs = 0; // cars that took an offer
  let offerJobsWithExtras = 0; // ...and bought something else too
  let offerRevenue = 0; // billed on offer lines
  let offerExtraRevenue = 0; // billed on the other lines of those jobs

  for (const job of todayJobs) {
    let jobHasOffer = false;
    let jobHasNonOffer = false;
    let jobOfferValue = 0;
    let jobOtherValue = 0;

    for (const item of job.items) {
      const price = Number(item.priceAtPurchase);
      const isOffer = item.offer !== null;

      const key = item.offer?.id ?? item.service?.id ?? "removed";
      const name = item.offer?.name ?? item.service?.name ?? "Removed";

      const entry = mix.get(key) ?? {
        id: key,
        name,
        kind: isOffer ? ("OFFER" as const) : ("SERVICE" as const),
        count: 0,
        revenue: 0,
      };

      mix.set(key, {
        ...entry,
        count: entry.count + 1,
        revenue: entry.revenue + price,
      });

      if (isOffer) {
        jobHasOffer = true;
        jobOfferValue += price;
      } else {
        jobHasNonOffer = true;
        jobOtherValue += price;
      }
    }

    if (jobHasOffer) {
      offerJobs += 1;
      offerRevenue += jobOfferValue;

      // The question worth asking about a promo: did it bring in
      // spend beyond the discounted item?
      if (jobHasNonOffer) {
        offerJobsWithExtras += 1;
        offerExtraRevenue += jobOtherValue;
      }
    }
  }

  const mixRows = [...mix.values()].sort((a, b) => b.revenue - a.revenue);

  // ── Bucket the week ───────────────────────────────────
  // Seed every day first so a zero day renders as a gap rather than
  // being silently skipped.
  const days = new Map<
    string,
    { mpesa: number; cash: number; cars: number; offerCars: number }
  >();

  for (let offset = 6; offset >= 0; offset--) {
    const key = nairobiDateKey(
      new Date(Date.now() - offset * 24 * 60 * 60 * 1000)
    );
    days.set(key, { mpesa: 0, cash: 0, cars: 0, offerCars: 0 });
  }

  for (const payment of weekPayments) {
    if (!payment.paidAt) continue;

    const bucket = days.get(nairobiDateKey(payment.paidAt));
    if (!bucket) continue;

    const amount = Number(payment.amount);
    if (payment.method === "MPESA") bucket.mpesa += amount;
    else bucket.cash += amount;
  }

  const hourly = new Array(24).fill(0) as number[];

  for (const job of weekJobs) {
    const hour = new Date(
      job.createdAt.getTime() + 3 * 60 * 60 * 1000
    ).getUTCHours();
    hourly[hour] += 1;

    const bucket = days.get(nairobiDateKey(job.createdAt));
    if (!bucket) continue;

    bucket.cars += 1;
    if (job.items.some((item) => item.offerId !== null)) {
      bucket.offerCars += 1;
    }
  }

  const weekCars = [...days.values()].reduce(
    (sum, day) => sum + day.cars,
    0
  );
  const weekOfferCars = [...days.values()].reduce(
    (sum, day) => sum + day.offerCars,
    0
  );

  return NextResponse.json({
    today: {
      revenue: money(todayTotal),
      transactions: todayPaid._count._all,
      jobs: todayJobs.length,
      mpesa: methodTotals.MPESA ?? { amount: "0.00", count: 0 },
      cash: methodTotals.CASH ?? { amount: "0.00", count: 0 },
      // null rather than a fake 100% when yesterday was zero
      changeVsYesterday:
        yesterdayTotal > 0
          ? (((todayTotal - yesterdayTotal) / yesterdayTotal) * 100).toFixed(1)
          : null,
    },

    queue: { inService, awaitingPayment },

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

    // Services and offers together, ranked by revenue
    mix: mixRows.slice(0, 8).map((entry) => ({
      id: entry.id,
      name: entry.name,
      kind: entry.kind,
      count: entry.count,
      revenue: money(entry.revenue),
    })),

    offers: {
      // Cars that took an offer today
      cars: offerJobs,
      // Of those, how many bought something else as well
      withExtras: offerJobsWithExtras,
      attachRate:
        offerJobs > 0
          ? ((offerJobsWithExtras / offerJobs) * 100).toFixed(0)
          : null,
      // What share of today's cars used a promo at all
      shareOfCars:
        todayJobs.length > 0
          ? ((offerJobs / todayJobs.length) * 100).toFixed(0)
          : null,
      revenue: money(offerRevenue),
      // The number that says whether the discount paid for itself
      extraRevenue: money(offerExtraRevenue),
      breakdown: mixRows
        .filter((entry) => entry.kind === "OFFER")
        .map((entry) => ({
          id: entry.id,
          name: entry.name,
          count: entry.count,
          revenue: money(entry.revenue),
        })),
      liveCount: liveOfferCount,
    },

    selfDeclaration: {
      total: selfDeclared,
      corrected,
      correctionRate:
        selfDeclared > 0 ? ((corrected / selfDeclared) * 100).toFixed(1) : null,
    },

    week: [...days.entries()].map(([date, bucket]) => ({
      date,
      mpesa: money(bucket.mpesa),
      cash: money(bucket.cash),
      total: money(bucket.mpesa + bucket.cash),
      cars: bucket.cars,
      offerCars: bucket.offerCars,
    })),

    weekOffers: {
      cars: weekCars,
      offerCars: weekOfferCars,
      shareOfCars:
        weekCars > 0 ? ((weekOfferCars / weekCars) * 100).toFixed(0) : null,
    },

    hourly: hourly.map((count, hour) => ({ hour, count })),
  });
}