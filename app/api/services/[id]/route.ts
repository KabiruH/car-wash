// app/api/services/[id]/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { priceProblem } from "@/app/api/services/route";

/**
 * GET    /api/services/:id
 * PATCH  /api/services/:id   name, description, price, category, order, isActive
 * DELETE /api/services/:id   deactivates; hard-deletes only if never used
 *
 * Price changes are safe: job_items store priceAtPurchase, so old
 * jobs and receipts keep the figure the customer actually agreed to.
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

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const service = await prisma.service.findUnique({
    where: { id },
    select: SELECT,
  });

  if (!service) {
    return NextResponse.json({ error: "Service not found" }, { status: 404 });
  }

  return NextResponse.json({
    service: { ...service, price: service.price.toString() },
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
    vehicleCategory?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const existing = await prisma.service.findUnique({
    where: { id },
    select: { id: true, name: true, price: true, isActive: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Service not found" }, { status: 404 });
  }

  const data: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) {
      return NextResponse.json({ error: "Enter a service name" }, { status: 400 });
    }

    const clash = await prisma.service.findFirst({
      where: { name, id: { not: id } },
      select: { id: true },
    });

    if (clash) {
      return NextResponse.json(
        { error: "Another service already has that name" },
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

  if (body.vehicleCategory !== undefined) {
    if (
      body.vehicleCategory !== null &&
      body.vehicleCategory !== "" &&
      !isCategory(body.vehicleCategory)
    ) {
      return NextResponse.json(
        { error: "Unknown vehicle category" },
        { status: 400 }
      );
    }
    data.vehicleCategory = isCategory(body.vehicleCategory)
      ? body.vehicleCategory
      : null;
  }

  if (body.sortOrder !== undefined) {
    data.sortOrder = Number(body.sortOrder);
  }

  if (body.isActive !== undefined) {
    data.isActive = body.isActive;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const service = await prisma.service.update({
    where: { id },
    data,
    select: SELECT,
  });

  // Price history is the thing an owner will ask about six months
  // from now — "why was this wash 500 in March?"
  const priceChanged =
    data.price !== undefined && Number(existing.price) !== Number(data.price);

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: priceChanged ? "SERVICE_PRICE_CHANGED" : "SERVICE_UPDATED",
      entityType: "Service",
      entityId: id,
      details: {
        changed: Object.keys(data),
        ...(priceChanged
          ? {
              from: existing.price.toString(),
              to: service.price.toString(),
            }
          : {}),
      },
    },
  });

  return NextResponse.json({
    service: { ...service, price: service.price.toString() },
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const service = await prisma.service.findUnique({
    where: { id },
    select: { id: true, name: true, isActive: true },
  });

  if (!service) {
    return NextResponse.json({ error: "Service not found" }, { status: 404 });
  }

  // Used on a job? It can never leave — receipts and history depend
  // on the row existing. Deactivate so it stops appearing on /pay.
  const timesUsed = await prisma.jobItem.count({ where: { serviceId: id } });

  if (timesUsed > 0) {
    if (!service.isActive) {
      return NextResponse.json(
        { error: "This service is already deactivated" },
        { status: 409 }
      );
    }

    await prisma.$transaction([
      prisma.service.update({ where: { id }, data: { isActive: false } }),
      prisma.auditLog.create({
        data: {
          userId: auth.session.userId,
          action: "SERVICE_DEACTIVATED",
          entityType: "Service",
          entityId: id,
          details: { name: service.name, timesUsed },
        },
      }),
    ]);

    return NextResponse.json({
      deactivated: true,
      deleted: false,
      message: `"${service.name}" has been used on ${timesUsed} job(s), so it was deactivated rather than deleted. Past receipts keep working.`,
    });
  }

  // Never used — safe to remove entirely (a typo'd entry, say)
  await prisma.$transaction([
    prisma.service.delete({ where: { id } }),
    prisma.auditLog.create({
      data: {
        userId: auth.session.userId,
        action: "SERVICE_DELETED",
        entityType: "Service",
        entityId: id,
        details: { name: service.name },
      },
    }),
  ]);

  return NextResponse.json({ deactivated: false, deleted: true });
}