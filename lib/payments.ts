// lib/payments.ts

import { prisma } from "@/lib/prisma";
import { computeTotals, generateReceiptNumber, getJobById } from "@/lib/jobs";

/**
 * One place where a payment becomes real, used by both the Daraja
 * callback and the cash route.
 *
 * Idempotent by design: Daraja retries callbacks, and a cashier will
 * double-tap "Record cash" on a laggy tablet. Marking an already-PAID
 * payment paid again must be a no-op, not a second settlement.
 */

export type SettleResult = {
  changed: boolean;
  jobCompleted: boolean;
  receiptNumber?: string;
};

export async function markPaymentPaid(params: {
  paymentId: string;
  mpesaReceiptNumber?: string | null;
  phoneNumber?: string | null;
  rawCallback?: unknown;
  paidAt?: Date;
}): Promise<SettleResult> {
  const existing = await prisma.payment.findUnique({
    where: { id: params.paymentId },
    select: { id: true, jobId: true, status: true },
  });

  if (!existing) {
    return { changed: false, jobCompleted: false };
  }

  // Already settled — Daraja is just retrying
  if (existing.status === "PAID") {
    return { changed: false, jobCompleted: false };
  }

  await prisma.payment.update({
    where: { id: params.paymentId },
    data: {
      status: "PAID",
      paidAt: params.paidAt ?? new Date(),
      mpesaReceiptNumber: params.mpesaReceiptNumber ?? undefined,
      phoneNumber: params.phoneNumber ?? undefined,
      rawCallback: params.rawCallback
        ? (params.rawCallback as object)
        : undefined,
    },
  });

  const settlement = await settleJobIfCleared(existing.jobId);

  return { changed: true, ...settlement };
}

export async function markPaymentFailed(params: {
  paymentId: string;
  reason?: string;
  rawCallback?: unknown;
  cancelled?: boolean;
}): Promise<boolean> {
  const existing = await prisma.payment.findUnique({
    where: { id: params.paymentId },
    select: { status: true },
  });

  // Never walk a PAID payment backwards
  if (!existing || existing.status === "PAID") return false;
  if (existing.status !== "PENDING") return false;

  await prisma.payment.update({
    where: { id: params.paymentId },
    data: {
      status: params.cancelled ? "CANCELLED" : "FAILED",
      rawCallback: params.rawCallback
        ? (params.rawCallback as object)
        : undefined,
    },
  });

  return true;
}

/**
 * Close the job and issue a receipt once the balance reaches zero.
 * Called after every successful payment; does nothing on partials.
 */
export async function settleJobIfCleared(jobId: string): Promise<{
  jobCompleted: boolean;
  receiptNumber?: string;
}> {
  const job = await getJobById(jobId);
  if (!job) return { jobCompleted: false };

  const { balance, total } = computeTotals(job);

  if (balance > 0) return { jobCompleted: false };

  // A receipt already exists if this job was completed, reopened by a
  // staff addition, and settled again. Update it rather than duplicate.
  const existingReceipt = await prisma.receipt.findUnique({
    where: { jobId },
    select: { id: true, receiptNumber: true },
  });

  if (existingReceipt) {
    await prisma.$transaction([
      prisma.receipt.update({
        where: { jobId },
        data: { totalAmount: total },
      }),
      prisma.job.update({
        where: { id: jobId },
        data: { status: "COMPLETED", closedAt: new Date() },
      }),
    ]);

    return {
      jobCompleted: true,
      receiptNumber: existingReceipt.receiptNumber,
    };
  }

  const receiptNumber = await prisma.$transaction(async (tx) => {
    const number = await generateReceiptNumber(tx);

    await tx.receipt.create({
      data: { receiptNumber: number, jobId, totalAmount: total },
    });

    await tx.job.update({
      where: { id: jobId },
      data: { status: "COMPLETED", closedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        action: "JOB_SETTLED",
        entityType: "Job",
        entityId: jobId,
        details: { receiptNumber: number, total },
      },
    });

    return number;
  });

  return { jobCompleted: true, receiptNumber };
}

/** How long an STK push may sit unanswered before we give up on it. */
export const STK_TIMEOUT_MS = 90_000;