import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { clearSessionCookie, getSession } from "@/lib/auth";

/**
 * POST /api/auth/logout
 *
 * Matters more here than in most apps: the tablet is a shared device,
 * and verified_by / recorded_by are only meaningful if the person at
 * the screen is the person in the session.
 */

export async function POST() {
  const session = await getSession();

  if (session) {
    await prisma.auditLog.create({
      data: {
        userId: session.userId,
        action: "USER_SIGNED_OUT",
        entityType: "User",
        entityId: session.userId,
      },
    });
  }

  await clearSessionCookie();

  return NextResponse.json({ ok: true });
}