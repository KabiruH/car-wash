// app/api/users/[id]/password/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApi } from "@/lib/api-auth";
import {
  generateInitialPassword,
  hashPassword,
  passwordProblem,
  verifyPassword,
} from "@/lib/password";
import { clearSessionCookie } from "@/lib/auth";

/**
 * PUT /api/users/:id/password
 *
 * Two callers, two rules:
 *   - changing your own          -> must supply currentPassword
 *   - admin resetting another's  -> no current password needed; omit
 *                                   newPassword to have one generated
 *
 * A cashier who forgot their password asks the owner. There is no
 * email reset flow because staff accounts have no verified email.
 */

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApi();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const isSelf = auth.session.userId === id;
  const isAdmin = auth.session.role === "ADMIN";

  if (!isSelf && !isAdmin) {
    return NextResponse.json(
      { error: "You can only change your own password" },
      { status: 403 }
    );
  }

  let body: { currentPassword?: string; newPassword?: string };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, phone: true, passwordHash: true },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // An admin resetting someone else can leave it blank and get the
  // same surname-plus-digits string used at creation
  const generated = !isSelf && !body.newPassword;
  const newPassword =
    body.newPassword ?? (generated ? generateInitialPassword(user.name, user.phone) : "");

  const weak = passwordProblem(newPassword);
  if (weak) {
    return NextResponse.json({ error: weak }, { status: 400 });
  }

  if (isSelf) {
    const current = body.currentPassword ?? "";
    if (!current) {
      return NextResponse.json(
        { error: "Enter your current password" },
        { status: 400 }
      );
    }

    const valid = await verifyPassword(current, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "Your current password is wrong" },
        { status: 401 }
      );
    }

    const unchanged = await verifyPassword(newPassword, user.passwordHash);
    if (unchanged) {
      return NextResponse.json(
        { error: "Choose a password you haven't used here before" },
        { status: 400 }
      );
    }

    // The generated password is guessable from a name and a number.
    // Refusing it here is the point of the whole flag.
    const isGeneratedPattern =
      newPassword === generateInitialPassword(user.name, user.phone);

    if (isGeneratedPattern) {
      return NextResponse.json(
        {
          error:
            "That's the temporary password. Choose something only you know.",
        },
        { status: 400 }
      );
    }
  }

  await prisma.user.update({
    where: { id },
    data: {
      passwordHash: await hashPassword(newPassword),
      // Cleared when they choose their own; set again on a reset,
      // because a reset hands out another guessable string
      mustChangePassword: !isSelf,
    },
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: isSelf ? "PASSWORD_CHANGED" : "PASSWORD_RESET_BY_ADMIN",
      entityType: "User",
      entityId: id,
    },
  });

  // Changing your own password signs you out everywhere, including
  // the shared tablet someone left logged in.
  if (isSelf) {
    await clearSessionCookie();
    return NextResponse.json({ ok: true, signedOut: true });
  }

  return NextResponse.json({
    ok: true,
    signedOut: false,
    // Shown once so the admin can read it out
    temporaryPassword: generated ? newPassword : null,
  });
}