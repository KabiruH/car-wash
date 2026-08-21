// app/api/receipts/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { normalizePlate } from "@/lib/plate";
import { startOfNairobiDay, endOfNairobiDay } from "@/lib/reports";

/**
 * GET /api/receipts?from=&to=&plate=&limit=&cursor=
 * Staff only — the cashier's "view and reprint receipts" list.
 *
 * A single receipt is fetched by number at /api/receipts/:number,
 * which is public so a customer can pull up their own.
 */

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);

  const limit = Math.min(Number(searchParams.get("limit") ?? 50), 200);
  const cursor = searchParams.get("cursor");
  const plate = searchParams.get("plate");
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  const where: Record<string, unknown> = {};

  if (from || to) {
    const issuedAt: Record<string, Date> = {};
    if (from) issuedAt.gte = startOfNairobiDay(new Date(from));
    // "to" is a date the user picked — include the whole day
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      issuedAt.lte = end;
    }
    where.issuedAt = issuedAt;
  }

  if (plate) {
    where.job = { vehicle: { plateNumber: normalizePlate(plate) } };
  }

  const receipts = await prisma.receipt.findMany({
    where,
    orderBy: { issuedAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      receiptNumber: true,
      totalAmount: true,
      issuedAt: true,
      job: {
        select: {
          id: true,
          jobNumber: true,
          vehicle: { select: { plateNumber: true } },
          payments: {
            where: { status: "PAID" },
            select: { method: true },
          },
        },
      },
    },
  });

  const hasMore = receipts.length > limit;
  const page = hasMore ? receipts.slice(0, limit) : receipts;

  return NextResponse.json({
    receipts: page.map((receipt) => ({
      id: receipt.id,
      receiptNumber: receipt.receiptNumber,
      totalAmount: receipt.totalAmount.toString(),
      issuedAt: receipt.issuedAt,
      jobNumber: receipt.job.jobNumber,
      plateNumber: receipt.job.vehicle.plateNumber,
      // A job can be settled part cash, part M-Pesa
      methods: [...new Set(receipt.job.payments.map((p) => p.method))],
    })),
    nextCursor: hasMore ? page[page.length - 1].id : null,
  });
}