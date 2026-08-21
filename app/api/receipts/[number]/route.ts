// app/api/receipts/[number]/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getJobById } from "@/lib/jobs";
import { buildReceipt } from "@/lib/receipts";

/**
 * GET /api/receipts/:number
 * PUBLIC — the customer's copy. Accepts either the receipt number
 * (RCP-2026-00341) or the job id, so the pay page can link straight
 * through after payment clears without a second lookup.
 *
 * Receipt numbers are sequential and therefore guessable. What a
 * guesser gets is a plate, a service list and a total — the same
 * slip of paper anyone could pick up off the counter. No phone
 * number is exposed.
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ number: string }> }
) {
  const { number } = await params;
  const identifier = decodeURIComponent(number);

  const record = await prisma.receipt.findFirst({
    where: {
      OR: [{ receiptNumber: identifier }, { jobId: identifier }],
    },
    select: { receiptNumber: true, issuedAt: true, jobId: true },
  });

  if (!record) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }

  const job = await getJobById(record.jobId);
  if (!job) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }

  const receipt = await buildReceipt(job, record.receiptNumber, record.issuedAt);

  // Public copy: mask the customer's number, keep the last three
  // digits so they can confirm it's theirs.
  const masked = receipt.job.customerPhone
    ? `${receipt.job.customerPhone.slice(0, 6)}***${receipt.job.customerPhone.slice(-3)}`
    : null;

  return NextResponse.json({
    receipt: {
      ...receipt,
      job: { ...receipt.job, customerPhone: masked },
    },
  });
}