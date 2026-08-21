// app/api/users/[id]/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { normalizePhone } from "@/lib/format";

/**
 * GET   /api/users/:id   fetch one staff member
 * PATCH /api/users/:id   update name, phone, email, role, isActive
 *
 * There is no DELETE. Deactivate instead — every cash payment carries
 * recordedById and every job carries createdById, and those must keep
 * resolving for the audit trail to mean anything.
 */

const ROLES = ["ADMIN", "CASHIER"] as const;
type Role = (typeof ROLES)[number];

const SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

function isRole(value: unknown): value is Role {
  return typeof value === "string" && ROLES.includes(value as Role);
}

/** Refuse any change that would leave the system with no way in. */
async function wouldOrphanSystem(
  userId: string,
  nextRole: Role | undefined,
  nextActive: boolean | undefined
): Promise<boolean> {
  const losingAdmin =
    (nextRole !== undefined && nextRole !== "ADMIN") || nextActive === false;

  if (!losingAdmin) return false;

  const otherActiveAdmins = await prisma.user.count({
    where: { role: "ADMIN", isActive: true, id: { not: userId } },
  });

  return otherActiveAdmins === 0;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const user = await prisma.user.findUnique({
    where: { id },
    select: SELECT,
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({ user });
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
    phone?: string;
    email?: string | null;
    role?: string;
    isActive?: boolean;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const existing = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, role: true, isActive: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const isSelf = auth.session.userId === id;
  const data: Record<string, unknown> = {};

  // ── Name ──────────────────────────────────────────────
  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) {
      return NextResponse.json({ error: "Enter a name" }, { status: 400 });
    }
    data.name = name;
  }

  // ── Phone ─────────────────────────────────────────────
  if (body.phone !== undefined) {
    const msisdn = normalizePhone(body.phone);
    if (!msisdn) {
      return NextResponse.json(
        { error: "Enter a valid Safaricom number, e.g. 0712 345 678" },
        { status: 400 }
      );
    }

    const taken = await prisma.user.findFirst({
      where: { phone: msisdn, id: { not: id } },
      select: { id: true },
    });
    if (taken) {
      return NextResponse.json(
        { error: "That phone number belongs to another account" },
        { status: 409 }
      );
    }
    data.phone = msisdn;
  }

  // ── Email ─────────────────────────────────────────────
  if (body.email !== undefined) {
    const email = body.email?.trim() || null;
    if (email) {
      const taken = await prisma.user.findFirst({
        where: { email, id: { not: id } },
        select: { id: true },
      });
      if (taken) {
        return NextResponse.json(
          { error: "That email belongs to another account" },
          { status: 409 }
        );
      }
    }
    data.email = email;
  }

  // ── Role ──────────────────────────────────────────────
  if (body.role !== undefined) {
    if (!isRole(body.role)) {
      return NextResponse.json(
        { error: "Role must be ADMIN or CASHIER" },
        { status: 400 }
      );
    }
    // An admin demoting themselves loses access mid-request
    if (isSelf && body.role !== "ADMIN") {
      return NextResponse.json(
        { error: "You can't change your own role. Ask another admin." },
        { status: 400 }
      );
    }
    data.role = body.role;
  }

  // ── Active ────────────────────────────────────────────
  if (body.isActive !== undefined) {
    if (isSelf && body.isActive === false) {
      return NextResponse.json(
        { error: "You can't deactivate your own account" },
        { status: 400 }
      );
    }
    data.isActive = body.isActive;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  // Last line of defence: never lock everyone out
  if (existing.role === "ADMIN") {
    const orphan = await wouldOrphanSystem(
      id,
      data.role as Role | undefined,
      data.isActive as boolean | undefined
    );
    if (orphan) {
      return NextResponse.json(
        { error: "This is the only active admin. Promote someone else first." },
        { status: 400 }
      );
    }
  }

  const user = await prisma.user.update({
    where: { id },
    data,
    select: SELECT,
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "USER_UPDATED",
      entityType: "User",
      entityId: id,
      details: {
        changed: Object.keys(data),
        before: {
          name: existing.name,
          role: existing.role,
          isActive: existing.isActive,
        },
        after: { name: user.name, role: user.role, isActive: user.isActive },
      },
    },
  });

  return NextResponse.json({ user });
}