// app/api/payments/callback/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { markPaymentFailed, markPaymentPaid } from "@/lib/payments";

/**
 * POST /api/payments/callback?s=<MPESA_CALLBACK_SECRET>
 * PUBLIC — Safaricom calls this. It is the only source of truth for
 * whether money moved. Never trust the client's word for it.
 *
 * Two rules that matter more than the code:
 *   1. ALWAYS return 200 with ResultCode 0, even on our own errors.
 *      A non-200 makes Daraja retry for hours.
 *   2. Everything here is idempotent. Retries are normal.
 */

type CallbackItem = { Name: string; Value?: string | number };

type DarajaCallback = {
  Body?: {
    stkCallback?: {
      MerchantRequestID?: string;
      CheckoutRequestID?: string;
      ResultCode?: number;
      ResultDesc?: string;
      CallbackMetadata?: { Item?: CallbackItem[] };
    };
  };
};

/** Daraja's "acknowledged" response. Anything else triggers retries. */
const ACK = NextResponse.json({ ResultCode: 0, ResultDesc: "Accepted" });

function readMetadata(items: CallbackItem[] = []) {
  const find = (name: string) =>
    items.find((item) => item.Name === name)?.Value;

  return {
    receipt: find("MpesaReceiptNumber")?.toString() ?? null,
    phone: find("PhoneNumber")?.toString() ?? null,
    amount: Number(find("Amount") ?? 0),
    transactionDate: find("TransactionDate")?.toString() ?? null,
  };
}

/**
 * Daraja's timestamp is 20260821143015 — not parseable by Date().
 * Treat it as East Africa Time.
 */
function parseDarajaDate(value: string | null): Date | undefined {
  if (!value || value.length !== 14) return undefined;

  const iso =
    `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` +
    `T${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(12, 14)}+03:00`;

  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/**
 * The push response and the callback race each other. The window is
 * tiny — the customer has to enter a PIN — but a slow Daraja response
 * could land the callback first. Retry briefly before giving up.
 */
async function findPayment(checkoutRequestId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const payment = await prisma.payment.findUnique({
      where: { checkoutRequestId },
      select: { id: true, status: true, jobId: true },
    });

    if (payment) return payment;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }

  return null;
}

export async function POST(request: Request) {
  // ── Verify the caller ────────────────────────────────
  const secret = process.env.MPESA_CALLBACK_SECRET;
  if (secret) {
    const provided = new URL(request.url).searchParams.get("s");
    if (provided !== secret) {
      // Don't tell an attacker what's wrong; don't let Daraja retry either
      return ACK;
    }
  }

  let body: DarajaCallback;
  try {
    body = await request.json();
  } catch {
    return ACK;
  }

  const stk = body.Body?.stkCallback;
  const checkoutRequestId = stk?.CheckoutRequestID;

  if (!checkoutRequestId) {
    await prisma.auditLog.create({
      data: {
        action: "MPESA_CALLBACK_MALFORMED",
        entityType: "Payment",
        entityId: "unknown",
        details: body as object,
      },
    });
    return ACK;
  }

  const payment = await findPayment(checkoutRequestId);

  if (!payment) {
    // Orphan callback — log the whole thing so it can be reconciled
    // by hand against the M-Pesa statement.
    await prisma.auditLog.create({
      data: {
        action: "MPESA_CALLBACK_ORPHANED",
        entityType: "Payment",
        entityId: checkoutRequestId,
        details: body as object,
      },
    });
    return ACK;
  }

  const resultCode = Number(stk?.ResultCode ?? -1);

  // ── Success ──────────────────────────────────────────
  if (resultCode === 0) {
    const meta = readMetadata(stk?.CallbackMetadata?.Item);

    const settlement = await markPaymentPaid({
      paymentId: payment.id,
      mpesaReceiptNumber: meta.receipt,
      phoneNumber: meta.phone,
      rawCallback: body,
      paidAt: parseDarajaDate(meta.transactionDate),
    });

    if (settlement.changed) {
      await prisma.auditLog.create({
        data: {
          action: "MPESA_PAYMENT_CONFIRMED",
          entityType: "Payment",
          entityId: payment.id,
          details: {
            jobId: payment.jobId,
            mpesaReceipt: meta.receipt,
            amount: meta.amount,
            jobCompleted: settlement.jobCompleted,
            receiptNumber: settlement.receiptNumber ?? null,
          },
        },
      });
    }

    return ACK;
  }

  // ── Failure or cancellation ──────────────────────────
  // 1032 = customer cancelled at the PIN prompt
  // 1037 = timeout, no response from the phone
  const cancelled = resultCode === 1032;

  const changed = await markPaymentFailed({
    paymentId: payment.id,
    reason: stk?.ResultDesc,
    rawCallback: body,
    cancelled,
  });

  if (changed) {
    await prisma.auditLog.create({
      data: {
        action: cancelled ? "MPESA_PAYMENT_CANCELLED" : "MPESA_PAYMENT_FAILED",
        entityType: "Payment",
        entityId: payment.id,
        details: {
          jobId: payment.jobId,
          resultCode,
          resultDesc: stk?.ResultDesc ?? null,
        },
      },
    });
  }

  return ACK;
}