// app/api/services/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { getSession } from "@/lib/auth";

/**
 * GET  /api/services?includeInactive=true   list
 * POST /api/services                        create (admin)
 *
 * GET is public — the customer's /pay page needs the rate card, and
 * prices are on a signboard at the gate anyway. includeInactive is
 * honoured for signed-in staff only.
 */

const CATEGORIES = [
  "SALOON",
  "SUV",
  "PICKUP",
  "LORRY",
  "MOTORCYCLE",
  "OTHER",
] as const;

type Category = (typeof CATEGORIES)[number];

function isCategory(value: unknown): value is Category {
  return typeof value === "string" && CATEGORIES.includes(value as Category);
}

/** Reject NaN, negatives, and more than 2 decimal places. */
export function priceProblem(value: unknown): string | null {
  const price = Number(value);
  if (!Number.isFinite(price)) return "Enter a valid price";
  if (price < 0) return "Price can't be negative";
  if (price > 1_000_000) return "That price looks wrong";
  if (Math.round(price * 100) !== price * 100) {
    return "Price can have at most 2 decimal places";
  }
  return null;
}

const SELECT = {
  id: true,
  name: true,
  description: true,
  price: true,
  vehicleCategory: true,
  isActive: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const wantsInactive = searchParams.get("includeInactive") === "true";

  // Only staff may see the deactivated rate card
  const session = wantsInactive ? await getSession() : null;
  const includeInactive = wantsInactive && session !== null;

  const services = await prisma.service.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: SELECT,
  });

  return NextResponse.json({
    services: services.map((service) => ({
      ...service,
      price: service.price.toString(),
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
    vehicleCategory?: string | null;
    sortOrder?: number;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const name = body.name?.trim();
  if (!name) {
    return NextResponse.json({ error: "Enter a service name" }, { status: 400 });
  }

  const badPrice = priceProblem(body.price);
  if (badPrice) {
    return NextResponse.json({ error: badPrice }, { status: 400 });
  }

  if (
    body.vehicleCategory != null &&
    body.vehicleCategory !== "" &&
    !isCategory(body.vehicleCategory)
  ) {
    return NextResponse.json(
      { error: "Unknown vehicle category" },
      { status: 400 }
    );
  }

  // Names appear on receipts; two "Full Wash" entries would confuse
  // both the cashier and the customer reading their history.
  const clash = await prisma.service.findFirst({
    where: { name: { equals: name } },
    select: { id: true, isActive: true },
  });

  if (clash) {
    return NextResponse.json(
      {
        error: clash.isActive
          ? "A service with that name already exists"
          : "A deactivated service has that name. Reactivate it instead.",
      },
      { status: 409 }
    );
  }

  // Append to the end of the list unless told otherwise
  const last = await prisma.service.findFirst({
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });

  const service = await prisma.service.create({
    data: {
      name,
      description: body.description?.trim() || null,
      price: Number(body.price),
      vehicleCategory: isCategory(body.vehicleCategory)
        ? body.vehicleCategory
        : null,
      sortOrder: body.sortOrder ?? (last?.sortOrder ?? 0) + 1,
    },
    select: SELECT,
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "SERVICE_CREATED",
      entityType: "Service",
      entityId: service.id,
      details: { name: service.name, price: service.price.toString() },
    },
  });

  return NextResponse.json(
    { service: { ...service, price: service.price.toString() } },
    { status: 201 }
  );
}