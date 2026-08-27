// app/api/reports/detailed/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { normalizePlate } from "@/lib/plate";
import { nairobiDateKey, resolveRange } from "@/lib/reports";
import type { Prisma } from "@/generated/prisma/client";

/**
 * GET /api/reports/detailed
 *
 * Filters: period|from|to, method, status, cashierId, serviceId,
 *          initiatedBy, plate, q
 *
 * Admin only. One request returns the rows AND every breakdown the
 * printed report needs — the database is far away, so six round
 * trips to render one page would be felt.
 */

const MAX_ROWS = 2000;

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const range = resolveRange(searchParams);

  const and: Prisma.PaymentWhereInput[] = [];
  const where: Prisma.PaymentWhereInput = {
    createdAt: { gte: range.from, lte: range.to },
  };

  // ── Status ────────────────────────────────────────────
  // Default to settled money; a report padded with abandoned STK
  // pushes is not a report.
  const status = searchParams.get("status");
  if (!status || status === "PAID") {
    where.status = "PAID";
  } else if (status !== "ALL") {
    where.status = status as Prisma.PaymentWhereInput["status"];
  }

  const method = searchParams.get("method");
  if (method === "MPESA" || method === "CASH") where.method = method;

  const cashierId = searchParams.get("cashierId");
  if (cashierId) where.recordedById = cashierId;

  const plate = searchParams.get("plate");
  if (plate) {
    and.push({ job: { vehicle: { plateNumber: normalizePlate(plate) } } });
  }

  // Staff-logged vs customer self-declared
  const initiatedBy = searchParams.get("initiatedBy");
  if (initiatedBy === "STAFF" || initiatedBy === "CUSTOMER") {
    and.push({ job: { initiatedBy } });
  }

  // Payments on jobs that included a particular service
  const serviceId = searchParams.get("serviceId");
  if (serviceId) {
    and.push({ job: { items: { some: { serviceId } } } });
  }

  const query = searchParams.get("q")?.trim();
  if (query) {
    and.push({
      OR: [
        { mpesaReceiptNumber: { contains: query.toUpperCase() } },
        { job: { jobNumber: { contains: query.toUpperCase() } } },
        {
          job: {
            vehicle: { plateNumber: { contains: normalizePlate(query) } },
          },
        },
      ],
    });
  }

  if (and.length) where.AND = and;

  const payments = await prisma.payment.findMany({
    where,
    orderBy: { createdAt: "asc" },
    take: MAX_ROWS,
    select: {
      id: true,
      method: true,
      amount: true,
      status: true,
      mpesaReceiptNumber: true,
      paidAt: true,
      createdAt: true,
      recordedBy: { select: { id: true, name: true } },
      job: {
        select: {
          id: true,
          jobNumber: true,
          initiatedBy: true,
          vehicle: { select: { plateNumber: true } },
          items: {
            select: {
              priceAtPurchase: true,
              service: { select: { id: true, name: true } },
              offer: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });

  // ── Breakdowns, computed here rather than in more queries ──
  const byMethod = new Map<string, { amount: number; count: number }>();
  const byCashier = new Map<string, { name: string; amount: number; count: number }>();
  const byDay = new Map<string, number>();
  const byService = new Map<string, { name: string; count: number; billed: number }>();

  // A job with two payments would otherwise have its services
  // counted twice
  const countedJobs = new Set<string>();

  let total = 0;

  for (const payment of payments) {
    const amount = Number(payment.amount);
    total += amount;

    const method = byMethod.get(payment.method) ?? { amount: 0, count: 0 };
    byMethod.set(payment.method, {
      amount: method.amount + amount,
      count: method.count + 1,
    });

    if (payment.method === "CASH") {
      const key = payment.recordedBy?.id ?? "unattributed";
      const entry = byCashier.get(key) ?? {
        name: payment.recordedBy?.name ?? "Unattributed",
        amount: 0,
        count: 0,
      };
      byCashier.set(key, {
        name: entry.name,
        amount: entry.amount + amount,
        count: entry.count + 1,
      });
    }

    const dayKey = nairobiDateKey(payment.paidAt ?? payment.createdAt);
    byDay.set(dayKey, (byDay.get(dayKey) ?? 0) + amount);

    if (!countedJobs.has(payment.job.id)) {
      countedJobs.add(payment.job.id);

      for (const item of payment.job.items) {
        const id = item.service?.id ?? item.offer?.id ?? "unknown";
        const name = item.service?.name ?? item.offer?.name ?? "Removed";
        const entry = byService.get(id) ?? { name, count: 0, billed: 0 };

        byService.set(id, {
          name,
          count: entry.count + 1,
          billed: entry.billed + Number(item.priceAtPurchase),
        });
      }
    }
  }

  const money = (value: number) => value.toFixed(2);

  return NextResponse.json({
    range: { from: range.from, to: range.to, label: range.label },
    truncated: payments.length === MAX_ROWS,

    rows: payments.map((payment) => ({
      id: payment.id,
      date: payment.paidAt ?? payment.createdAt,
      jobNumber: payment.job.jobNumber,
      plateNumber: payment.job.vehicle.plateNumber,
      services: payment.job.items.map(
        (item) => item.service?.name ?? item.offer?.name ?? "Service"
      ),
      amount: money(Number(payment.amount)),
      method: payment.method,
      status: payment.status,
      reference: payment.mpesaReceiptNumber,
      recordedBy: payment.recordedBy?.name ?? null,
      source: payment.job.initiatedBy,
    })),

    summary: {
      total: money(total),
      count: payments.length,
      jobs: countedJobs.size,
      average: payments.length ? money(total / countedJobs.size) : "0.00",
      mpesa: {
        amount: money(byMethod.get("MPESA")?.amount ?? 0),
        count: byMethod.get("MPESA")?.count ?? 0,
      },
      cash: {
        amount: money(byMethod.get("CASH")?.amount ?? 0),
        count: byMethod.get("CASH")?.count ?? 0,
      },
    },

    byService: [...byService.entries()]
      .map(([id, entry]) => ({
        id,
        name: entry.name,
        count: entry.count,
        billed: money(entry.billed),
      }))
      .sort((a, b) => Number(b.billed) - Number(a.billed)),

    byCashier: [...byCashier.entries()]
      .map(([id, entry]) => ({
        id,
        name: entry.name,
        amount: money(entry.amount),
        count: entry.count,
      }))
      .sort((a, b) => Number(b.amount) - Number(a.amount)),

    byDay: [...byDay.entries()]
      .map(([date, amount]) => ({ date, amount: money(amount) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  });
}