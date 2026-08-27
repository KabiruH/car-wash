// app/api/offers/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { getSession } from "@/lib/auth";
import {
  OFFER_SELECT,
  liveOfferWhere,
  parseDate,
  resolveOfferPrice,
  serializeOffer,
} from "@/lib/offers";

/**
 * GET  /api/offers?scope=live|all
 * POST /api/offers
 *
 * Priced either directly, or as a percentage off a service. See
 * resolveOfferPrice in lib/offers.ts for why the maths happens here
 * rather than in the browser.
 */

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") ?? "live";

  // "all" includes expired and deactivated — staff only
  const session = scope === "all" ? await getSession() : null;
  const showAll = scope === "all" && session !== null;

  const offers = await prisma.offer.findMany({
    where: showAll ? {} : liveOfferWhere(),
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: OFFER_SELECT,
  });

  return NextResponse.json({ offers: offers.map(serializeOffer) });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let body: {
    name?: string;
    description?: string | null;
    price?: number | string;
    basisServiceId?: string | null;
    discountPercent?: number | string | null;
    startsAt?: string | null;
    endsAt?: string | null;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const name = body.name?.trim();
  if (!name) {
    return NextResponse.json({ error: "Enter an offer name" }, { status: 400 });
  }

  const resolved = await resolveOfferPrice(body);
  if ("error" in resolved) {
    return NextResponse.json({ error: resolved.error }, { status: 400 });
  }

  const startsAt = parseDate(body.startsAt);
  const endsAt = parseDate(body.endsAt);

  if (startsAt === "invalid" || endsAt === "invalid") {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  if (startsAt && endsAt && startsAt > endsAt) {
    return NextResponse.json(
      { error: "The offer can't end before it starts" },
      { status: 400 }
    );
  }

  const clash = await prisma.offer.findFirst({
    where: { name },
    select: { id: true },
  });

  if (clash) {
    return NextResponse.json(
      { error: "An offer with that name already exists" },
      { status: 409 }
    );
  }

  const offer = await prisma.offer.create({
    data: {
      name,
      description: body.description?.trim() || resolved.autoDescription,
      price: resolved.price,
      basisServiceId: resolved.basisServiceId,
      discountPercent: resolved.discountPercent,
      startsAt,
      endsAt,
    },
    select: OFFER_SELECT,
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "OFFER_CREATED",
      entityType: "Offer",
      entityId: offer.id,
      details: {
        name: offer.name,
        price: offer.price.toString(),
        discountPercent: resolved.discountPercent,
        basisServiceId: resolved.basisServiceId,
      },
    },
  });

  return NextResponse.json({ offer: serializeOffer(offer) }, { status: 201 });
}