// app/api/offers/[id]/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import {
  OFFER_SELECT,
  parseDate,
  resolveOfferPrice,
  serializeOffer,
} from "@/lib/offers";

/**
 * GET    /api/offers/:id
 * PATCH  /api/offers/:id   name, description, price or %, dates, isActive
 * DELETE /api/offers/:id   deactivates if used, deletes if never used
 *
 * PATCH accepts the same two pricing shapes as POST, so an admin can
 * change "20% off" to "30% off" and have the figure recomputed rather
 * than working it out on paper.
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const offer = await prisma.offer.findUnique({
    where: { id },
    select: OFFER_SELECT,
  });

  if (!offer) {
    return NextResponse.json({ error: "Offer not found" }, { status: 404 });
  }

  return NextResponse.json({ offer: serializeOffer(offer) });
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
    basisServiceId?: string | null;
    discountPercent?: number | string | null;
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
    select: {
      id: true,
      name: true,
      price: true,
      startsAt: true,
      endsAt: true,
      discountPercent: true,
    },
  });

  if (!existing) {
    return NextResponse.json({ error: "Offer not found" }, { status: 404 });
  }

  const data: Record<string, unknown> = {};

  // ── Name ──────────────────────────────────────────────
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

  // ── Pricing ───────────────────────────────────────────
  // Only touched when the request actually carries pricing fields,
  // so a bare { isActive: false } toggle doesn't have to resend the
  // price and can't accidentally clear the percentage.
  const touchesPricing =
    body.price !== undefined ||
    body.basisServiceId !== undefined ||
    body.discountPercent !== undefined;

  if (touchesPricing) {
    const resolved = await resolveOfferPrice(body);
    if ("error" in resolved) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }

    data.price = resolved.price;
    data.basisServiceId = resolved.basisServiceId;
    data.discountPercent = resolved.discountPercent;

    // Refresh the generated blurb unless the admin wrote their own
    if (body.description === undefined && resolved.autoDescription) {
      data.description = resolved.autoDescription;
    }
  }

  // ── Dates ─────────────────────────────────────────────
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
    data.startsAt !== undefined
      ? (data.startsAt as Date | null)
      : existing.startsAt;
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
    select: OFFER_SELECT,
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
          ? {
              from: existing.price.toString(),
              to: offer.price.toString(),
              fromPercent: existing.discountPercent?.toString() ?? null,
              toPercent: offer.discountPercent?.toString() ?? null,
            }
          : {}),
      },
    },
  });

  return NextResponse.json({ offer: serializeOffer(offer) });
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

  // Used on a job? The row can never leave — receipts depend on it.
  const timesUsed = await prisma.jobItem.count({ where: { offerId: id } });

  if (timesUsed > 0) {
    if (!offer.isActive) {
      return NextResponse.json(
        { error: "This offer is already deactivated" },
        { status: 409 }
      );
    }

    await prisma.offer.update({ where: { id }, data: { isActive: false } });

    await prisma.auditLog.create({
      data: {
        userId: auth.session.userId,
        action: "OFFER_DEACTIVATED",
        entityType: "Offer",
        entityId: id,
        details: { name: offer.name, timesUsed },
      },
    });

    return NextResponse.json({
      deactivated: true,
      deleted: false,
      message: `"${offer.name}" has been used on ${timesUsed} job(s), so it was deactivated rather than deleted.`,
    });
  }

  await prisma.offer.delete({ where: { id } });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "OFFER_DELETED",
      entityType: "Offer",
      entityId: id,
      details: { name: offer.name },
    },
  });

  return NextResponse.json({ deactivated: false, deleted: true });
}