// app/api/vehicles/[plate]/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { isPlausiblePlate, normalizePlate } from "@/lib/plate";
import { computeTotals, itemLabel } from "@/lib/jobs";

/**
 * GET /api/vehicles/:plate?limit=20
 * Staff only.
 *
 * Two jobs at once:
 *   - the history table from the proposal (date, service, amount,
 *     method, status) keyed on plate rather than a customer account
 *   - the "have we seen this car before" glance the attendant wants
 *     while logging a job in
 *
 * Kept staff-only deliberately. A plate is public information on the
 * street, so anyone could look up anyone's wash history if this were
 * open — a small privacy hole with no upside.
 */

export async function GET(
  request: Request,
  { params }: { params: Promise<{ plate: string }> }
) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { plate: raw } = await params;
  const input = decodeURIComponent(raw);

  if (!isPlausiblePlate(input)) {
    return NextResponse.json(
      { error: "That doesn't look like a number plate" },
      { status: 400 }
    );
  }

  const plateNumber = normalizePlate(input);
  const { searchParams } = new URL(request.url);
  const limit = Math.min(Number(searchParams.get("limit") ?? 20), 100);

  const vehicle = await prisma.vehicle.findUnique({
    where: { plateNumber },
    select: { id: true, plateNumber: true, lastPhone: true, createdAt: true },
  });

  // Not an error — a first-time car is the normal case
  if (!vehicle) {
    return NextResponse.json({
      vehicle: { plateNumber, lastPhone: null, firstSeen: null },
      summary: { visits: 0, totalSpent: "0.00", lastVisit: null },
      history: [],
    });
  }

  const jobs = await prisma.job.findMany({
    where: { vehicleId: vehicle.id },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      items: { include: { service: true, offer: true } },
      payments: true,
      receipt: { select: { receiptNumber: true } },
    },
  });

  const history = jobs.map((job) => {
    const totals = computeTotals(job);

    const methods = [
      ...new Set(
        job.payments
          .filter((payment) => payment.status === "PAID")
          .map((payment) => payment.method)
      ),
    ];

    return {
      jobId: job.id,
      jobNumber: job.jobNumber,
      date: job.createdAt,
      services: job.items.map(itemLabel),
      amount: totals.total.toFixed(2),
      paid: totals.paid.toFixed(2),
      balance: totals.balance.toFixed(2),
      // Empty when nothing has been paid yet — the UI shows a dash
      methods,
      status: job.status,
      receiptNumber: job.receipt?.receiptNumber ?? null,
    };
  });

  // Lifetime figures, not just the page we returned
  const settled = await prisma.payment.aggregate({
    where: { status: "PAID", job: { vehicleId: vehicle.id } },
    _sum: { amount: true },
  });

  const visits = await prisma.job.count({
    where: { vehicleId: vehicle.id, status: { not: "CANCELLED" } },
  });

  return NextResponse.json({
    vehicle: {
      plateNumber: vehicle.plateNumber,
      lastPhone: vehicle.lastPhone,
      firstSeen: vehicle.createdAt,
    },
    summary: {
      visits,
      totalSpent: (Number(settled._sum.amount ?? 0)).toFixed(2),
      lastVisit: jobs[0]?.createdAt ?? null,
    },
    history,
  });
}