// app/api/users/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { normalizePhone } from "@/lib/format";
import {
  generateInitialPassword,
  hashPassword,
  passwordProblem,
} from "@/lib/password";

/**
 * GET  /api/users   list staff
 * POST /api/users   create a cashier or admin
 *
 * When no password is supplied, one is generated from the surname
 * and phone number and returned ONCE in the response so the admin
 * can read it out. The account is flagged mustChangePassword, so
 * that string stops working the moment they replace it.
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
  mustChangePassword: true,
  createdAt: true,
} as const;

function isRole(value: unknown): value is Role {
  return typeof value === "string" && ROLES.includes(value as Role);
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const users = await prisma.user.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: SELECT,
  });

  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let body: {
    name?: string;
    phone?: string;
    email?: string | null;
    role?: string;
    password?: string;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const name = body.name?.trim();
  const email = body.email?.trim() || null;
  const role = body.role ?? "CASHIER";

  if (!name) {
    return NextResponse.json({ error: "Enter a name" }, { status: 400 });
  }

  if (!isRole(role)) {
    return NextResponse.json(
      { error: "Role must be ADMIN or CASHIER" },
      { status: 400 }
    );
  }

  const msisdn = normalizePhone(body.phone ?? "");
  if (!msisdn) {
    return NextResponse.json(
      { error: "Enter a valid Safaricom number, e.g. 0712 345 678" },
      { status: 400 }
    );
  }

  const taken = await prisma.user.findUnique({
    where: { phone: msisdn },
    select: { id: true },
  });

  if (taken) {
    return NextResponse.json(
      { error: "That phone number is already registered" },
      { status: 409 }
    );
  }

  if (email) {
    const emailTaken = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (emailTaken) {
      return NextResponse.json(
        { error: "That email is already registered" },
        { status: 409 }
      );
    }
  }

  // Generated unless the admin typed one
  const generated = !body.password;
  const password = body.password ?? generateInitialPassword(name, msisdn);

  const weak = passwordProblem(password);
  if (weak) {
    return NextResponse.json({ error: weak }, { status: 400 });
  }

  const user = await prisma.user.create({
    data: {
      name,
      phone: msisdn,
      email,
      role,
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
    },
    select: SELECT,
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "USER_CREATED",
      entityType: "User",
      entityId: user.id,
      // Never the password itself, generated or not
      details: { name: user.name, phone: user.phone, role: user.role },
    },
  });

  return NextResponse.json(
    {
      user,
      // Returned once, at creation. Never retrievable afterwards —
      // the hash is one-way, so a lost password means a reset.
      temporaryPassword: password,
      generated,
    },
    { status: 201 }
  );
}