// app/api/transactions/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import {
  PAYMENT_SELECT,
  buildPaymentWhere,
  serializeTransaction,
} from "@/lib/transactions";

/**
 * GET /api/transactions
 *
 * Filters: from, to, method, status, cashierId, plate, q
 * Paging:  limit (default 50, max 200), cursor
 *
 * Staff only. This is the payment-centric view the cashier's portal
 * needs — /api/jobs answers "what's in the bay", this answers
 * "what money moved".
 *
 * Defaults to PAID only, because a list padded with abandoned STK
 * pushes is not a transaction list. Pass status= explicitly, or
 * status=ALL, to see the rest.
 */

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);

  const limit = Math.min(Number(searchParams.get("limit") ?? 50), 200);
  const cursor = searchParams.get("cursor");

  const where = buildPaymentWhere(searchParams);

  // Sensible default: settled money only
  const status = searchParams.get("status");
  if (!status) {
    where.status = "PAID";
  } else if (status === "ALL") {
    delete where.status;
  }

  const rows = await prisma.payment.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: PAYMENT_SELECT,
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  // Totals across the whole filtered set, not just this page —
  // a cashier closing the till needs the day's figure, not page one's.
  const [settled, byMethod, count] = await Promise.all([
    prisma.payment.aggregate({
      where: { ...where, status: "PAID" },
      _sum: { amount: true },
    }),
    prisma.payment.groupBy({
      by: ["method"],
      where: { ...where, status: "PAID" },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.payment.count({ where }),
  ]);

  const methodTotals = Object.fromEntries(
    byMethod.map((entry) => [
      entry.method,
      {
        amount: Number(entry._sum.amount ?? 0).toFixed(2),
        count: entry._count._all,
      },
    ])
  );

  return NextResponse.json({
    transactions: page.map(serializeTransaction),
    nextCursor: hasMore ? page[page.length - 1].id : null,
    summary: {
      matched: count,
      totalPaid: Number(settled._sum.amount ?? 0).toFixed(2),
      mpesa: methodTotals.MPESA ?? { amount: "0.00", count: 0 },
      cash: methodTotals.CASH ?? { amount: "0.00", count: 0 },
    },
  });
}