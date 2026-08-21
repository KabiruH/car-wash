// lib/receipts.ts

import { prisma } from "@/lib/prisma";
import { computeTotals, itemLabel, type FullJob } from "@/lib/jobs";
import { getSetting } from "@/lib/settings";

/**
 * Assembles the receipt document from the job, so the API, a printed
 * copy, and any future PDF all render the same numbers.
 *
 * Nothing here is stored beyond receiptNumber and totalAmount — the
 * receipt is a view over the job, which means a staff addition that
 * reopens a job produces an updated receipt under the same number.
 */

export type ReceiptDocument = {
  receiptNumber: string;
  issuedAt: Date;
  business: {
    name: string;
    phone: string;
    location: string;
  };
  job: {
    jobNumber: string;
    plateNumber: string;
    customerPhone: string | null;
    servedAt: Date;
  };
  items: { name: string; price: string }[];
  payments: {
    method: "MPESA" | "CASH";
    amount: string;
    reference: string | null;
    paidAt: Date | null;
    recordedBy: string | null;
  }[];
  total: string;
  paid: string;
  balance: string;
  status: "PAID" | "PART_PAID";
};

export async function buildReceipt(
  job: FullJob,
  receiptNumber: string,
  issuedAt: Date
): Promise<ReceiptDocument> {
  const totals = computeTotals(job);

  const [name, phone, location] = await Promise.all([
    getSetting("business_name", "Clean Republiq Auto Wash"),
    getSetting("business_phone", ""),
    getSetting("business_location", "Nairobi"),
  ]);

  // Who took the cash — the accountability line in the audit trail
  const recorderIds = job.payments
    .map((payment) => payment.recordedById)
    .filter((id): id is string => Boolean(id));

  const recorders = recorderIds.length
    ? await prisma.user.findMany({
        where: { id: { in: recorderIds } },
        select: { id: true, name: true },
      })
    : [];

  const recorderName = new Map(recorders.map((user) => [user.id, user.name]));

  return {
    receiptNumber,
    issuedAt,
    business: { name, phone, location },
    job: {
      jobNumber: job.jobNumber,
      plateNumber: job.vehicle.plateNumber,
      customerPhone: job.customerPhone,
      servedAt: job.serviceEndedAt ?? job.createdAt,
    },
    items: job.items.map((item) => ({
      name: itemLabel(item),
      price: item.priceAtPurchase.toString(),
    })),
    payments: job.payments
      .filter((payment) => payment.status === "PAID")
      .map((payment) => ({
        method: payment.method,
        amount: payment.amount.toString(),
        reference: payment.mpesaReceiptNumber,
        paidAt: payment.paidAt,
        recordedBy: payment.recordedById
          ? recorderName.get(payment.recordedById) ?? null
          : null,
      })),
    total: totals.total.toFixed(2),
    paid: totals.paid.toFixed(2),
    balance: totals.balance.toFixed(2),
    status: totals.balance > 0 ? "PART_PAID" : "PAID",
  };
}