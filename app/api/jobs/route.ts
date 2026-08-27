// app/api/jobs/route.ts

import { NextResponse } from "next/server";
import { prisma, TX_OPTIONS } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { isPlausiblePlate, normalizePlate } from "@/lib/plate";
import { normalizePhone } from "@/lib/format";
import {
  OPEN_STATUSES,
  generateJobNumber,
  getJobById,
  getOpenJobForPlate,
  serializeJob,
  upsertVehicle,
} from "@/lib/jobs";

/**
 * GET  /api/jobs?status=open|all&limit=50   the attendant's queue
 * POST /api/jobs                            attendant logs a car in
 *
 * Staff only. Customers reach jobs through /api/jobs/lookup.
 */

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("status") ?? "open";
  const limit = Math.min(Number(searchParams.get("limit") ?? 50), 200);

  const where =
    scope === "open" ? { status: { in: [...OPEN_STATUSES] } } : {};

  const jobs = await prisma.job.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      vehicle: true,
      items: { include: { service: true, offer: true } },
      payments: true,
      createdBy: { select: { id: true, name: true } },
      closedBy: { select: { id: true, name: true } },
    },
  });

  return NextResponse.json({ jobs: jobs.map(serializeJob) });
}

export async function POST(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  let body: {
    plate?: string;
    phone?: string | null;
    serviceIds?: string[];
    offerIds?: string[];
    note?: string;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const plateRaw = body.plate ?? "";
  if (!isPlausiblePlate(plateRaw)) {
    return NextResponse.json(
      { error: "That doesn't look like a number plate" },
      { status: 400 }
    );
  }

  const plate = normalizePlate(plateRaw);
  const serviceIds = body.serviceIds ?? [];
  const offerIds = body.offerIds ?? [];

  if (serviceIds.length === 0 && offerIds.length === 0) {
    return NextResponse.json(
      { error: "Choose at least one service" },
      { status: 400 }
    );
  }

  // Phone is optional at this stage — the attendant may only have
  // the plate as the car rolls in. It gets captured at payment.
  let phone: string | null = null;
  if (body.phone) {
    phone = normalizePhone(body.phone);
    if (!phone) {
      return NextResponse.json(
        { error: "Enter a valid Safaricom number, e.g. 0712 345 678" },
        { status: 400 }
      );
    }
  }

  // Duplicate guard: one car, one open job
  const existing = await getOpenJobForPlate(plate);
  if (existing) {
    return NextResponse.json(
      {
        error: "This car already has an open job",
        job: serializeJob(existing),
      },
      { status: 409 }
    );
  }

  // Price snapshot: read live prices now, store them on the item,
  // never join back to services.price for historical figures.
  const services = await prisma.service.findMany({
    where: { id: { in: serviceIds }, isActive: true },
    select: { id: true, price: true },
  });

  const offers = await prisma.offer.findMany({
    where: { id: { in: offerIds }, isActive: true },
    select: { id: true, price: true },
  });

  if (services.length !== serviceIds.length || offers.length !== offerIds.length) {
    return NextResponse.json(
      { error: "One of those services is no longer available" },
      { status: 400 }
    );
  }

  const vehicle = await upsertVehicle(plate, phone);

  const created = await prisma.$transaction(async (tx) => {
    const jobNumber = await generateJobNumber(tx);

    const job = await tx.job.create({
      data: {
        jobNumber,
        vehicleId: vehicle.id,
        customerPhone: phone,
        status: "IN_SERVICE",
        initiatedBy: "STAFF",
        createdById: auth.session.userId,
        staffNote: body.note?.trim() || null,
        items: {
          create: [
            ...services.map((service) => ({
              serviceId: service.id,
              priceAtPurchase: service.price,
              addedById: auth.session.userId,
            })),
            ...offers.map((offer) => ({
              offerId: offer.id,
              priceAtPurchase: offer.price,
              addedById: auth.session.userId,
            })),
          ],
        },
      },
    });

    return job;
  }, TX_OPTIONS);

const job = await getJobById(created.id);

await prisma.auditLog.create({
  data: {
    userId: auth.session.userId,
    action: "JOB_CREATED",
    entityType: "Job",
    entityId: created.id,
    details: { jobNumber: created.jobNumber, plate, items: services.length + offers.length },
  },
});  return NextResponse.json({ job: job ? serializeJob(job) : null }, { status: 201 });
}