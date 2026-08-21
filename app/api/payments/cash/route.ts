// app/api/payments/cash/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { computeTotals, getJobById, serializeJob } from "@/lib/jobs";
import { settleJobIfCleared } from "@/lib/payments";

/**
 * POST /api/payments/cash
 * Staff only. Body: { jobId, amount? }
 *
 * amount omitted -> settle the full balance
 * amount given   -> part payment (deposit, or the customer is short)
 *
 * recordedById is the whole point of this route. Cash with no name
 * against it is the reconciliation problem the client is paying to
 * get rid of.
 */

export async function POST(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  let body: { jobId?: string; amount?: number | string; note?: string };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (!body.jobId) {
    return NextResponse.json({ error: "Which job?" }, { status: 400 });
  }

  const job = await getJobById(body.jobId);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (job.status === "CANCELLED") {
    return NextResponse.json(
      { error: "This job was cancelled" },
      { status: 409 }
    );
  }

  const { balance } = computeTotals(job);

  if (balance <= 0) {
    return NextResponse.json(
      { error: "This job is already fully paid", job: serializeJob(job) },
      { status: 409 }
    );
  }

  const amount =
    body.amount === undefined || body.amount === null
      ? balance
      : Number(body.amount);

  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json(
      { error: "Enter a valid amount" },
      { status: 400 }
    );
  }

  // Overpayment would create change-due the system can't track.
  // The cashier hands back change and records what's owed.
  if (amount > balance) {
    return NextResponse.json(
      {
        error: `That's more than the balance of ${balance.toFixed(
          2
        )}. Record the balance and give change.`,
      },
      { status: 400 }
    );
  }

  const payment = await prisma.payment.create({
    data: {
      jobId: job.id,
      method: "CASH",
      amount,
      status: "PAID",
      paidAt: new Date(),
      recordedById: auth.session.userId,
    },
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "CASH_RECORDED",
      entityType: "Payment",
      entityId: payment.id,
      details: {
        jobId: job.id,
        jobNumber: job.jobNumber,
        amount,
        note: body.note ?? null,
      },
    },
  });

  const settlement = await settleJobIfCleared(job.id);
  const updated = await getJobById(job.id);

  return NextResponse.json(
    {
      paymentId: payment.id,
      amount: amount.toFixed(2),
      jobCompleted: settlement.jobCompleted,
      receiptNumber: settlement.receiptNumber ?? null,
      job: updated ? serializeJob(updated) : null,
    },
    { status: 201 }
  );
}