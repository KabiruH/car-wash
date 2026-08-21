// app/api/payments/[id]/status/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { queryStkStatus } from "@/lib/mpesa";
import {
  STK_TIMEOUT_MS,
  markPaymentFailed,
  markPaymentPaid,
} from "@/lib/payments";
import { computeTotals, getJobById } from "@/lib/jobs";

/**
 * GET /api/payments/:id/status
 * PUBLIC — the pay page polls this while the customer enters their PIN.
 *
 * Normally the callback has already landed and this just reads the row.
 * When it hasn't, and the push is old enough, we ask Daraja directly:
 * callbacks do get dropped, and the customer's money is gone either way.
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const payment = await prisma.payment.findUnique({
    where: { id },
    select: {
      id: true,
      jobId: true,
      status: true,
      amount: true,
      method: true,
      checkoutRequestId: true,
      mpesaReceiptNumber: true,
      createdAt: true,
      paidAt: true,
    },
  });

  if (!payment) {
    return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  }

  let status = payment.status;

  // ── Fallback: ask Daraja when the callback is late ────
  const age = Date.now() - payment.createdAt.getTime();

  if (
    status === "PENDING" &&
    payment.checkoutRequestId &&
    age > 15_000 // give the callback a fair chance first
  ) {
    const query = await queryStkStatus(payment.checkoutRequestId);

    if (query.ok && query.resultCode !== undefined) {
      if (query.resultCode === "0") {
        await markPaymentPaid({
          paymentId: payment.id,
          rawCallback: { source: "stk_query", ...query },
        });
        status = "PAID";
      } else {
        await markPaymentFailed({
          paymentId: payment.id,
          reason: query.resultDesc,
          rawCallback: { source: "stk_query", ...query },
          cancelled: query.resultCode === "1032",
        });
        status = query.resultCode === "1032" ? "CANCELLED" : "FAILED";
      }
    } else if (age > STK_TIMEOUT_MS) {
      // Daraja unreachable and the prompt has long expired
      await markPaymentFailed({
        paymentId: payment.id,
        reason: "No response from M-Pesa",
      });
      status = "FAILED";
    }
  }

  const job = await getJobById(payment.jobId);
  const totals = job ? computeTotals(job) : null;

  const receipt =
    status === "PAID" && job
      ? await prisma.receipt.findUnique({
          where: { jobId: job.id },
          select: { receiptNumber: true, totalAmount: true, issuedAt: true },
        })
      : null;

  return NextResponse.json({
    paymentId: payment.id,
    status,
    amount: payment.amount.toString(),
    mpesaReceiptNumber: payment.mpesaReceiptNumber,
    paidAt: payment.paidAt,
    job: job
      ? {
          id: job.id,
          jobNumber: job.jobNumber,
          plateNumber: job.vehicle.plateNumber,
          status: job.status,
          total: totals!.total.toFixed(2),
          paid: totals!.paid.toFixed(2),
          balance: totals!.balance.toFixed(2),
        }
      : null,
    receipt: receipt
      ? {
          receiptNumber: receipt.receiptNumber,
          totalAmount: receipt.totalAmount.toString(),
          issuedAt: receipt.issuedAt,
        }
      : null,
  });
}