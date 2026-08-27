// app/api/jobs/route.ts

import { NextResponse } from "next/server";
import { prisma, TX_OPTIONS } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { isPlausiblePlate, normalizePlate } from "@/lib/plate";
import { normalizePhone } from "@/lib/format";
import {
  JOB_INCLUDE,
  OPEN_STATUSES,
  generateJobNumber,
  getJobById,
  getOpenJobForPlate,
  serializeJob,
  upsertVehicle,
} from "@/lib/jobs";

/**
 * GET  /api/jobs?status=open|stale|all&hours=3&limit=50
 * POST /api/jobs
 *
 * status=stale returns jobs washed but unpaid for longer than
 * `hours` — the drive-off list. It's a job query, not a payment
 * one: money that never arrived leaves no payment row behind.
 */

const STALE_DEFAULT_HOURS = 3;

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("status") ?? "open";
  const limit = Math.min(Number(searchParams.get("limit") ?? 50), 200);

  let where = {};

  if (scope === "open") {
    where = { status: { in: [...OPEN_STATUSES] } };
  } else if (scope === "stale") {
    const hours = Math.max(
      1,
      Number(searchParams.get("hours") ?? STALE_DEFAULT_HOURS)
    );
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);

    where = {
      status: "AWAITING_PAYMENT",
      // Fall back to createdAt for self-declared jobs, which never
      // pass through an attendant marking the wash finished
      OR: [
        { serviceEndedAt: { lt: cutoff } },
        { serviceEndedAt: null, createdAt: { lt: cutoff } },
      ],
    };
  }

 const jobs = await prisma.job.findMany({
    where,
    orderBy: { createdAt: scope === "stale" ? "asc" : "desc" },
    take: limit,
    include: JOB_INCLUDE,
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

    return tx.job.create({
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
  }, TX_OPTIONS);

  // Outside the transaction: a lost audit row is a smaller problem
  // than a rolled-back job, and it's one fewer round trip inside
  // the critical window on a distant database.
  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "JOB_CREATED",
      entityType: "Job",
      entityId: created.id,
      details: {
        jobNumber: created.jobNumber,
        plate,
        items: services.length + offers.length,
      },
    },
  });

  const job = await getJobById(created.id);
  return NextResponse.json({ job: job ? serializeJob(job) : null }, { status: 201 });
}