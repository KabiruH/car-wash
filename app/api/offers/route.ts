// app/api/offers/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { getSession } from "@/lib/auth";
import { priceProblem } from "@/app/api/services/route";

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

/** Active, and inside its date window if it has one. */
export function liveOfferWhere(now = new Date()) {
  return {
    isActive: true,
    AND: [
      { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
      { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
    ],
  };
}

function parseDate(value: unknown): Date | null | "invalid" {
  if (value === null || value === undefined || value === "") return null;
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? "invalid" : parsed;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") ?? "live";

  // "all" includes expired and deactivated — staff only
  const session = scope === "all" ? await getSession() : null;
  const showAll = scope === "all" && session !== null;

  const offers = await prisma.offer.findMany({
    where: showAll ? {} : liveOfferWhere(),
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: SELECT,
  });

  return NextResponse.json({
    offers: offers.map((offer) => ({
      ...offer,
      price: offer.price.toString(),
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let body: {
    name?: string;
    description?: string | null;
    price?: number | string;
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

  const badPrice = priceProblem(body.price);
  if (badPrice) {
    return NextResponse.json({ error: badPrice }, { status: 400 });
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
      description: body.description?.trim() || null,
      price: Number(body.price),
      startsAt,
      endsAt,
    },
    select: SELECT,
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
        startsAt: offer.startsAt,
        endsAt: offer.endsAt,
      },
    },
  });

  return NextResponse.json(
    { offer: { ...offer, price: offer.price.toString() } },
    { status: 201 }
  );
}