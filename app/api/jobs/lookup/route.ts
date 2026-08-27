// app/api/jobs/lookup/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOpenJobForPlate, serializeJob } from "@/lib/jobs";
import { isPlausiblePlate, normalizePlate } from "@/lib/plate";
import { OFFER_SELECT, liveOfferWhere, serializeOffer } from "@/lib/offers";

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

  const [services, offers] = await Promise.all([
    prisma.service.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, description: true, price: true },
    }),
    prisma.offer.findMany({
      where: liveOfferWhere(),
      orderBy: { name: "asc" },
      select: OFFER_SELECT,
    }),
  ]);

  return NextResponse.json({
    job: null,
    plate: normalizePlate(raw),
    services: services.map((service) => ({
      ...service,
      price: service.price.toString(),
    })),
    offers: offers.map(serializeOffer),
  });
}