// app/api/payments/stk/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isPlausiblePlate, normalizePlate } from "@/lib/plate";
import { normalizePhone } from "@/lib/format";
import {
  computeTotals,
  generateJobNumber,
  getJobById,
  getOpenJobForPlate,
  serializeJob,
  upsertVehicle,
} from "@/lib/jobs";
import { initiateStkPush } from "@/lib/mpesa";
import { STK_TIMEOUT_MS } from "@/lib/payments";

/**
 * POST /api/payments/stk
 * PUBLIC — this is the customer tapping "Pay" after scanning the QR.
 *
 * Body: { plate, phone, jobId? , serviceIds?, offerIds? }
 *
 *   jobId given      -> pay the balance on that job
 *   no jobId         -> customer self-declares; a CUSTOMER job is
 *                       created at AWAITING_PAYMENT, and the
 *                       attendant can still add to it before the
 *                       car leaves.
 */

export async function POST(request: Request) {
  let body: {
    plate?: string;
    phone?: string;
    jobId?: string | null;
    serviceIds?: string[] | null;
    offerIds?: string[] | null;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  // ── Validate inputs ───────────────────────────────────
  const phone = normalizePhone(body.phone ?? "");
  if (!phone) {
    return NextResponse.json(
      { error: "Enter a valid Safaricom number, e.g. 0712 345 678" },
      { status: 400 }
    );
  }

  if (!isPlausiblePlate(body.plate ?? "")) {
    return NextResponse.json(
      { error: "That doesn't look like a number plate" },
      { status: 400 }
    );
  }

  const plate = normalizePlate(body.plate!);

  // ── Resolve or create the job ─────────────────────────
  let job = body.jobId
    ? await getJobById(body.jobId)
    : await getOpenJobForPlate(plate);

  if (job && job.vehicle.plateNumber !== plate) {
    return NextResponse.json(
      { error: "That job belongs to a different vehicle" },
      { status: 400 }
    );
  }

  if (job && job.status === "CANCELLED") {
    return NextResponse.json(
      { error: "This job was cancelled" },
      { status: 409 }
    );
  }

  if (!job) {
    const serviceIds = body.serviceIds ?? [];
    const offerIds = body.offerIds ?? [];

    if (serviceIds.length === 0 && offerIds.length === 0) {
      return NextResponse.json(
        { error: "Choose at least one service" },
        { status: 400 }
      );
    }

    const services = await prisma.service.findMany({
      where: { id: { in: serviceIds }, isActive: true },
      select: { id: true, price: true },
    });

    const offers = await prisma.offer.findMany({
      where: { id: { in: offerIds }, isActive: true },
      select: { id: true, price: true },
    });

    if (
      services.length !== serviceIds.length ||
      offers.length !== offerIds.length
    ) {
      return NextResponse.json(
        { error: "One of those services is no longer available" },
        { status: 400 }
      );
    }

    const vehicle = await upsertVehicle(plate, phone);

    const created = await prisma.$transaction(async (tx) => {
      const jobNumber = await generateJobNumber(tx);

      const record = await tx.job.create({
        data: {
          jobNumber,
          vehicleId: vehicle.id,
          customerPhone: phone,
          // The wash is already done when a customer self-declares
          status: "AWAITING_PAYMENT",
          initiatedBy: "CUSTOMER",
          createdById: null,
          serviceEndedAt: new Date(),
          items: {
            create: [
              ...services.map((service) => ({
                serviceId: service.id,
                priceAtPurchase: service.price,
              })),
              ...offers.map((offer) => ({
                offerId: offer.id,
                priceAtPurchase: offer.price,
              })),
            ],
          },
        },
      });

      await tx.auditLog.create({
        data: {
          action: "JOB_SELF_DECLARED",
          entityType: "Job",
          entityId: record.id,
          details: { jobNumber, plate, phone },
        },
      });

      return record;
    });

    job = await getJobById(created.id);
  }

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  // ── Work out what's owed ──────────────────────────────
  const { balance } = computeTotals(job);

  if (balance <= 0) {
    return NextResponse.json(
      { error: "This job is already fully paid", job: serializeJob(job) },
      { status: 409 }
    );
  }

  // ── Don't stack STK pushes ────────────────────────────
  // A customer who taps twice, or whose first prompt is still on
  // screen, should get the existing request back — not a second
  // PIN prompt for the same money.
  const inFlight = await prisma.payment.findFirst({
    where: {
      jobId: job.id,
      method: "MPESA",
      status: "PENDING",
      createdAt: { gte: new Date(Date.now() - STK_TIMEOUT_MS) },
    },
    orderBy: { createdAt: "desc" },
  });

  if (inFlight) {
    return NextResponse.json({
      paymentId: inFlight.id,
      amount: inFlight.amount.toString(),
      alreadyPending: true,
      message: "Check your phone — a payment request is already waiting.",
    });
  }

  // ── Record intent BEFORE calling Daraja ───────────────
  // If the push succeeds but the response is lost, we still have a
  // row to reconcile against rather than an untracked payment.
  const payment = await prisma.payment.create({
    data: {
      jobId: job.id,
      method: "MPESA",
      amount: balance,
      status: "PENDING",
      phoneNumber: phone,
      parentPaymentId: job.payments.find((p) => p.status === "PAID")?.id ?? null,
    },
  });

  const result = await initiateStkPush({
    phone,
    amount: balance,
    accountReference: plate,
    description: "Car wash",
  });

  if (!result.ok) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: { status: "FAILED" },
    });

    return NextResponse.json(
      { error: result.error ?? "M-Pesa request failed. Try again." },
      { status: 502 }
    );
  }

  await prisma.payment.update({
    where: { id: payment.id },
    data: {
      merchantRequestId: result.merchantRequestId,
      checkoutRequestId: result.checkoutRequestId,
    },
  });

  // Make sure the customer's number is on the job for the receipt
  if (!job.customerPhone) {
    await prisma.job.update({
      where: { id: job.id },
      data: { customerPhone: phone },
    });
  }

  return NextResponse.json({
    paymentId: payment.id,
    jobId: job.id,
    amount: balance.toFixed(2),
    message: result.customerMessage ?? "Enter your M-Pesa PIN to complete.",
  });
}

