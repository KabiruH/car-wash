// app/api/reports/services/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { money, resolveRange } from "@/lib/reports";

/**
 * GET /api/reports/services?period=month
 * Admin only. Revenue by service — which washes actually pay.
 *
 * Counts what was SOLD, not what was collected. A job billed at
 * 800 that hasn't been paid still shows here; the revenue report
 * is where settled money lives. Both figures are returned so the
 * gap is visible rather than buried.
 */

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const range = resolveRange(searchParams);

  const jobWindow = {
    job: {
      createdAt: { gte: range.from, lte: range.to },
      status: { not: "CANCELLED" as const },
    },
  };

  const [serviceRows, offerRows] = await Promise.all([
    prisma.jobItem.groupBy({
      by: ["serviceId"],
      where: { serviceId: { not: null }, ...jobWindow },
      _count: { _all: true },
      _sum: { priceAtPurchase: true },
    }),

    prisma.jobItem.groupBy({
      by: ["offerId"],
      where: { offerId: { not: null }, ...jobWindow },
      _count: { _all: true },
      _sum: { priceAtPurchase: true },
    }),
  ]);

  const serviceIds = serviceRows
    .map((row) => row.serviceId)
    .filter((id): id is string => id !== null);

  const offerIds = offerRows
    .map((row) => row.offerId)
    .filter((id): id is string => id !== null);

  const [services, offers] = await Promise.all([
    serviceIds.length
      ? prisma.service.findMany({
          where: { id: { in: serviceIds } },
          select: { id: true, name: true, isActive: true },
        })
      : Promise.resolve([]),

    offerIds.length
      ? prisma.offer.findMany({
          where: { id: { in: offerIds } },
          select: { id: true, name: true, isActive: true },
        })
      : Promise.resolve([]),
  ]);

  const serviceMap = new Map(services.map((s) => [s.id, s]));
  const offerMap = new Map(offers.map((o) => [o.id, o]));

  const rows = [
    ...serviceRows.map((row) => {
      const service = row.serviceId ? serviceMap.get(row.serviceId) : null;
      return {
        id: row.serviceId,
        kind: "SERVICE" as const,
        // A deleted service can still own historical rows
        name: service?.name ?? "Removed service",
        isActive: service?.isActive ?? false,
        count: row._count._all,
        billed: Number(row._sum.priceAtPurchase ?? 0),
      };
    }),

    ...offerRows.map((row) => {
      const offer = row.offerId ? offerMap.get(row.offerId) : null;
      return {
        id: row.offerId,
        kind: "OFFER" as const,
        name: offer?.name ?? "Removed offer",
        isActive: offer?.isActive ?? false,
        count: row._count._all,
        billed: Number(row._sum.priceAtPurchase ?? 0),
      };
    }),
  ].sort((a, b) => b.billed - a.billed);

  const totalBilled = rows.reduce((sum, row) => sum + row.billed, 0);

  // Settled money in the same window, so the shortfall is explicit
  const collected = await prisma.payment.aggregate({
    where: {
      status: "PAID",
      job: {
        createdAt: { gte: range.from, lte: range.to },
        status: { not: "CANCELLED" },
      },
    },
    _sum: { amount: true },
  });

  const totalCollected = Number(collected._sum.amount ?? 0);

  return NextResponse.json({
    range: { from: range.from, to: range.to, label: range.label },
    services: rows.map((row) => ({
      ...row,
      billed: money(row.billed),
      share:
        totalBilled > 0 ? ((row.billed / totalBilled) * 100).toFixed(1) : "0.0",
    })),
    totals: {
      billed: money(totalBilled),
      collected: money(totalCollected),
      outstanding: money(Math.max(0, totalBilled - totalCollected)),
    },
  });
}