// lib/offers.ts

import { prisma } from "@/lib/prisma";
import { applyDiscount, percentProblem, priceProblem } from "@/lib/pricing";
import type { Prisma } from "@/generated/prisma/client";

/**
 * One definition of what an offer looks like on the way out, so the
 * collection route and the single-offer route can't drift — which is
 * exactly what happened when each kept its own SELECT.
 */

export const OFFER_SELECT = {
  id: true,
  name: true,
  description: true,
  price: true,
  basisServiceId: true,
  discountPercent: true,
  startsAt: true,
  endsAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  basisService: { select: { id: true, name: true, price: true } },
} satisfies Prisma.OfferSelect;

export type OfferRow = Prisma.OfferGetPayload<{ select: typeof OFFER_SELECT }>;

/** Prisma Decimal must never reach JSON.stringify untouched. */
export function serializeOffer(offer: OfferRow) {
  return {
    id: offer.id,
    name: offer.name,
    description: offer.description,
    price: offer.price.toString(),
    basisServiceId: offer.basisServiceId,
    discountPercent: offer.discountPercent?.toString() ?? null,
    startsAt: offer.startsAt,
    endsAt: offer.endsAt,
    isActive: offer.isActive,
    createdAt: offer.createdAt,
    updatedAt: offer.updatedAt,
    basisService: offer.basisService
      ? {
          id: offer.basisService.id,
          name: offer.basisService.name,
          price: offer.basisService.price.toString(),
        }
      : null,
  };
}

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

export function parseDate(value: unknown): Date | null | "invalid" {
  if (value === null || value === undefined || value === "") return null;
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? "invalid" : parsed;
}

// ─────────────────────────────────────────────────────────
// Pricing
// ─────────────────────────────────────────────────────────

export type PriceInput = {
  price?: number | string | null;
  basisServiceId?: string | null;
  discountPercent?: number | string | null;
};

export type ResolvedPrice = {
  price: number;
  basisServiceId: string | null;
  discountPercent: number | null;
  autoDescription: string | null;
};

/**
 * An offer can be priced two ways: a figure, or a percentage off a
 * service. The percentage is resolved HERE, never in the browser —
 * client-side money math isn't something to trust.
 *
 * What gets stored is always absolute. The percentage rides along as
 * metadata so the admin can edit "20%" instead of "KES 400", but a
 * later edit to it can never move the figure on a receipt already
 * issued.
 */
export async function resolveOfferPrice(
  body: PriceInput
): Promise<ResolvedPrice | { error: string }> {
  const usingPercentage =
    body.basisServiceId != null &&
    body.basisServiceId !== "" &&
    body.discountPercent != null &&
    body.discountPercent !== "";

  if (!usingPercentage) {
    const bad = priceProblem(body.price);
    if (bad) return { error: bad };

    return {
      price: Number(body.price),
      basisServiceId: null,
      discountPercent: null,
      autoDescription: null,
    };
  }

  const badPercent = percentProblem(body.discountPercent);
  if (badPercent) return { error: badPercent };

  const percent = Number(body.discountPercent);

  const basis = await prisma.service.findUnique({
    where: { id: body.basisServiceId! },
    select: { id: true, name: true, price: true },
  });

  if (!basis) return { error: "That service no longer exists" };

  const basePrice = Number(basis.price);

  // An explicit price wins: "Full wash for 600" reads better on a
  // sign than 20% of 799, which is 639.
  const hasOverride = body.price != null && body.price !== "";

  if (hasOverride) {
    const bad = priceProblem(body.price);
    if (bad) return { error: bad };
  }

  return {
    price: hasOverride ? Number(body.price) : applyDiscount(basePrice, percent),
    basisServiceId: basis.id,
    discountPercent: percent,
    autoDescription: `${percent}% off ${basis.name} (normally KES ${basePrice.toLocaleString(
      "en-KE"
    )})`,
  };
}