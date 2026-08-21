// app/api/jobs/[id]/items/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { computeTotals, getJobById, serializeJob } from "@/lib/jobs";

/**
 * POST   /api/jobs/:id/items   { serviceIds?, offerIds? }
 * DELETE /api/jobs/:id/items   { itemId }
 *
 * This is the correction path for a customer who self-declared a
 * Basic Wash after a Full Detail. The attendant adds what was
 * actually done; the balance goes up; the customer pays the
 * difference before the car leaves.
 *
 * Items can be added right up until the job is COMPLETED, because
 * a customer may pay for the wash and then ask for waxing.
 */

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  let body: { serviceIds?: string[]; offerIds?: string[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const serviceIds = body.serviceIds ?? [];
  const offerIds = body.offerIds ?? [];

  if (serviceIds.length === 0 && offerIds.length === 0) {
    return NextResponse.json(
      { error: "Choose at least one service to add" },
      { status: 400 }
    );
  }

  const job = await getJobById(id);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (job.status === "CANCELLED") {
    return NextResponse.json(
      { error: "This job was cancelled" },
      { status: 409 }
    );
  }

  const services = await prisma.service.findMany({
    where: { id: { in: serviceIds }, isActive: true },
    select: { id: true, name: true, price: true },
  });

  const offers = await prisma.offer.findMany({
    where: { id: { in: offerIds }, isActive: true },
    select: { id: true, name: true, price: true },
  });

  if (services.length !== serviceIds.length || offers.length !== offerIds.length) {
    return NextResponse.json(
      { error: "One of those services is no longer available" },
      { status: 400 }
    );
  }

  // A completed job reopens for payment when new work is added
  const reopens = job.status === "COMPLETED";

  await prisma.$transaction(async (tx) => {
    await tx.jobItem.createMany({
      data: [
        ...services.map((service) => ({
          jobId: id,
          serviceId: service.id,
          priceAtPurchase: service.price,
          addedById: auth.session.userId,
        })),
        ...offers.map((offer) => ({
          jobId: id,
          offerId: offer.id,
          priceAtPurchase: offer.price,
          addedById: auth.session.userId,
        })),
      ],
    });

    await tx.job.update({
      where: { id },
      data: {
        // Flags a customer-declared job that staff had to correct.
        // This is what feeds the owner's "self-declaration accuracy" view.
        hasStaffAdditions:
          job.initiatedBy === "CUSTOMER" ? true : job.hasStaffAdditions,
        ...(reopens
          ? { status: "AWAITING_PAYMENT", closedAt: null, closedById: null }
          : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        userId: auth.session.userId,
        action: "JOB_ITEMS_ADDED",
        entityType: "Job",
        entityId: id,
        details: {
          added: [...services, ...offers].map((entry) => entry.name),
          reopened: reopens,
        },
      },
    });
  });

  const updated = await getJobById(id);
  return NextResponse.json({ job: updated ? serializeJob(updated) : null });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  let body: { itemId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (!body.itemId) {
    return NextResponse.json({ error: "Which item?" }, { status: 400 });
  }

  const job = await getJobById(id);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const item = job.items.find((entry) => entry.id === body.itemId);
  if (!item) {
    return NextResponse.json(
      { error: "That item isn't on this job" },
      { status: 404 }
    );
  }

  if (job.items.length === 1) {
    return NextResponse.json(
      { error: "A job needs at least one service. Cancel the job instead." },
      { status: 400 }
    );
  }

  // Removing an item below what's already been paid would create a
  // refund obligation the system can't honour.
  const totals = computeTotals(job);
  const newTotal = totals.total - Number(item.priceAtPurchase);

  if (newTotal < totals.paid) {
    return NextResponse.json(
      {
        error:
          "That would drop the bill below what's already been paid. Refunds are handled outside the system.",
      },
      { status: 409 }
    );
  }

  await prisma.$transaction([
    prisma.jobItem.delete({ where: { id: item.id } }),
    prisma.auditLog.create({
      data: {
        userId: auth.session.userId,
        action: "JOB_ITEM_REMOVED",
        entityType: "Job",
        entityId: id,
        details: {
          itemId: item.id,
          price: item.priceAtPurchase.toString(),
        },
      },
    }),
  ]);

  const updated = await getJobById(id);
  return NextResponse.json({ job: updated ? serializeJob(updated) : null });
}