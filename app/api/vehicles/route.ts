// app/api/vehicles/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { normalizePlate } from "@/lib/plate";

/**
 * GET /api/vehicles?q=KDA&limit=10
 * Staff only.
 *
 * Powers the attendant's plate field: type three characters and the
 * regulars appear, so a returning car is one tap instead of a
 * ten-character entry on a wet tablet. Also surfaces the last phone
 * used, which saves asking again at payment time.
 */

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const query = normalizePlate(searchParams.get("q") ?? "");
  const limit = Math.min(Number(searchParams.get("limit") ?? 10), 25);

  // Below three characters the list is noise, not help
  if (query.length < 3) {
    return NextResponse.json({ vehicles: [] });
  }

  const vehicles = await prisma.vehicle.findMany({
    where: { plateNumber: { startsWith: query } },
    orderBy: { updatedAt: "desc" },
    take: limit,
    select: {
      id: true,
      plateNumber: true,
      lastPhone: true,
      _count: { select: { jobs: true } },
    },
  });

  return NextResponse.json({
    vehicles: vehicles.map((vehicle) => ({
      plateNumber: vehicle.plateNumber,
      lastPhone: vehicle.lastPhone,
      visits: vehicle._count.jobs,
    })),
  });
}