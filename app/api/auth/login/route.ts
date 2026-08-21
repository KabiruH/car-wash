import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/format";
import { fakeVerify, verifyPassword } from "@/lib/password";
import { signSession, setSessionCookie } from "@/lib/auth";

/**
 * POST /api/auth/login
 * Body: { phone, password }
 *
 * Staff sign in with their phone number — it's what they know by heart
 * and what's already unique in the users table.
 */

export async function POST(request: Request) {
  let body: { phone?: string; password?: string };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { phone, password } = body;

  if (!phone || !password) {
    return NextResponse.json(
      { error: "Enter your phone number and password" },
      { status: 400 }
    );
  }

  const msisdn = normalizePhone(phone);
  if (!msisdn) {
    // Same shape as a wrong password — don't reveal which field is wrong
    await fakeVerify(password);
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { phone: msisdn },
    select: {
      id: true,
      name: true,
      role: true,
      passwordHash: true,
      isActive: true,
    },
  });

  if (!user) {
    await fakeVerify(password);
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  // Deactivated staff keep their history but lose access
  if (!user.isActive) {
    return NextResponse.json(
      { error: "This account has been deactivated. Speak to the owner." },
      { status: 403 }
    );
  }

  const token = await signSession({
    userId: user.id,
    name: user.name,
    role: user.role,
  });

  await setSessionCookie(token);

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "USER_SIGNED_IN",
      entityType: "User",
      entityId: user.id,
    },
  });

  return NextResponse.json({
    id: user.id,
    name: user.name,
    role: user.role,
  });
}