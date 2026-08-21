// app/api/offers/[id]/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { priceProblem } from "@/app/api/services/route";

/**
 * GET    /api/offers/:id
 * PATCH  /api/offers/:id
 * DELETE /api/offers/:id   deactivates if used, deletes if never used
 */

const SELECT = {
  id: true,
  name: true,
  description: true,
  price: true,
  startsAt: true,
  endsAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

function parseDate(value: unknown): Date | null | "invalid" {
  if (value === null || value === undefined || value === "") return null;
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? "invalid" : parsed;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const offer = await prisma.offer.findUnique({ where: { id }, select: SELECT });

  if (!offer) {
    return NextResponse.json({ error: "Offer not found" }, { status: 404 });
  }

  return NextResponse.json({
    offer: { ...offer, price: offer.price.toString() },
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  let body: {
    name?: string;
    description?: string | null;
    price?: number | string;
    startsAt?: string | null;
    endsAt?: string | null;
    isActive?: boolean;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const existing = await prisma.offer.findUnique({
    where: { id },
    select: { id: true, name: true, price: true, startsAt: true, endsAt: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Offer not found" }, { status: 404 });
  }

  const data: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) {
      return NextResponse.json({ error: "Enter an offer name" }, { status: 400 });
    }

    const clash = await prisma.offer.findFirst({
      where: { name, id: { not: id } },
      select: { id: true },
    });

    if (clash) {
      return NextResponse.json(
        { error: "Another offer already has that name" },
        { status: 409 }
      );
    }

    data.name = name;
  }

  if (body.description !== undefined) {
    data.description = body.description?.trim() || null;
  }

  if (body.price !== undefined) {
    const bad = priceProblem(body.price);
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
    data.price = Number(body.price);
  }

  if (body.startsAt !== undefined) {
    const parsed = parseDate(body.startsAt);
    if (parsed === "invalid") {
      return NextResponse.json({ error: "Invalid start date" }, { status: 400 });
    }
    data.startsAt = parsed;
  }

  if (body.endsAt !== undefined) {
    const parsed = parseDate(body.endsAt);
    if (parsed === "invalid") {
      return NextResponse.json({ error: "Invalid end date" }, { status: 400 });
    }
    data.endsAt = parsed;
  }

  if (body.isActive !== undefined) {
    data.isActive = body.isActive;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  // Check the window against whichever values end up applying
  const startsAt =
    data.startsAt !== undefined ? (data.startsAt as Date | null) : existing.startsAt;
  const endsAt =
    data.endsAt !== undefined ? (data.endsAt as Date | null) : existing.endsAt;

  if (startsAt && endsAt && startsAt > endsAt) {
    return NextResponse.json(
      { error: "The offer can't end before it starts" },
      { status: 400 }
    );
  }

  const offer = await prisma.offer.update({
    where: { id },
    data,
    select: SELECT,
  });

  const priceChanged =
    data.price !== undefined && Number(existing.price) !== Number(data.price);

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: priceChanged ? "OFFER_PRICE_CHANGED" : "OFFER_UPDATED",
      entityType: "Offer",
      entityId: id,
      details: {
        changed: Object.keys(data),
        ...(priceChanged
          ? { from: existing.price.toString(), to: offer.price.toString() }
          : {}),
      },
    },
  });

  return NextResponse.json({
    offer: { ...offer, price: offer.price.toString() },
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const offer = await prisma.offer.findUnique({
    where: { id },
    select: { id: true, name: true, isActive: true },
  });

  if (!offer) {
    return NextResponse.json({ error: "Offer not found" }, { status: 404 });
  }

  const timesUsed = await prisma.jobItem.count({ where: { offerId: id } });

  if (timesUsed > 0) {
    if (!offer.isActive) {
      return NextResponse.json(
        { error: "This offer is already deactivated" },
        { status: 409 }
      );
    }

    await prisma.$transaction([
      prisma.offer.update({ where: { id }, data: { isActive: false } }),
      prisma.auditLog.create({
        data: {
          userId: auth.session.userId,
          action: "OFFER_DEACTIVATED",
          entityType: "Offer",
          entityId: id,
          details: { name: offer.name, timesUsed },
        },
      }),
    ]);

    return NextResponse.json({
      deactivated: true,
      deleted: false,
      message: `"${offer.name}" has been used on ${timesUsed} job(s), so it was deactivated rather than deleted.`,
    });
  }

  await prisma.$transaction([
    prisma.offer.delete({ where: { id } }),
    prisma.auditLog.create({
      data: {
        userId: auth.session.userId,
        action: "OFFER_DELETED",
        entityType: "Offer",
        entityId: id,
        details: { name: offer.name },
      },
    }),
  ]);

  return NextResponse.json({ deactivated: false, deleted: true });
}