// app/api/jobs/lookup/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOpenJobForPlate, serializeJob } from "@/lib/jobs";
import { isPlausiblePlate, normalizePlate } from "@/lib/plate";

/**
 * GET /api/jobs/lookup?plate=KDA123A
 *
 * PUBLIC — no auth. This is the QR flow's first call.
 *
 * Returns either:
 *   { job: {...}, services: null }   attendant already logged this car
 *   { job: null, services: [...] }   nothing open; customer declares
 *
 * Deliberately leaks nothing sensitive: a stranger guessing plates
 * learns only that a car is mid-wash and what it owes, which is
 * what the attendant would tell them out loud anyway.
 */

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get("plate") ?? "";

  if (!isPlausiblePlate(raw)) {
    return NextResponse.json(
      { error: "That doesn't look like a number plate" },
      { status: 400 }
    );
  }

  const job = await getOpenJobForPlate(raw);

  if (job) {
    const serialized = serializeJob(job);

    // Nothing left to pay — send them to the receipt instead
    if (Number(serialized.balance) <= 0) {
      return NextResponse.json({
        job: serialized,
        services: null,
        settled: true,
      });
    }

    return NextResponse.json({ job: serialized, services: null });
  }

  const services = await prisma.service.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, description: true, price: true },
  });

  const now = new Date();
  const offers = await prisma.offer.findMany({
    where: {
      isActive: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, description: true, price: true },
  });

  return NextResponse.json({
    job: null,
    plate: normalizePlate(raw),
    services: services.map((service) => ({
      ...service,
      price: service.price.toString(),
    })),
    offers: offers.map((offer) => ({
      ...offer,
      price: offer.price.toString(),
    })),
  });
}