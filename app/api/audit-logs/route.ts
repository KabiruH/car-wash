// app/api/audit-logs/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";

/**
 * GET /api/audit-logs
 *
 * Filters: from, to, action, entityType, entityId, userId, q
 * Paging:  limit (default 50, max 200), cursor
 *
 * Admin only. This is the record of who did what — including things
 * an admin might prefer not to be visible, like resetting a
 * cashier's password or changing a price. It is read-only by design:
 * there is no endpoint that edits or deletes a log row, because an
 * editable audit trail is not an audit trail.
 */

/** Groupings for the UI's filter chips. */
const ACTION_GROUPS: Record<string, string[]> = {
  money: [
    "CASH_RECORDED",
    "MPESA_PAYMENT_CONFIRMED",
    "MPESA_PAYMENT_FAILED",
    "MPESA_PAYMENT_CANCELLED",
    "MPESA_CALLBACK_ORPHANED",
    "MPESA_CALLBACK_MALFORMED",
    "JOB_SETTLED",
  ],
  jobs: [
    "JOB_CREATED",
    "JOB_SELF_DECLARED",
    "JOB_SERVICE_ENDED",
    "JOB_CANCELLED",
    "JOB_ITEMS_ADDED",
    "JOB_ITEM_REMOVED",
  ],
  pricing: [
    "SERVICE_CREATED",
    "SERVICE_UPDATED",
    "SERVICE_PRICE_CHANGED",
    "SERVICE_DEACTIVATED",
    "SERVICE_DELETED",
    "OFFER_CREATED",
    "OFFER_UPDATED",
    "OFFER_PRICE_CHANGED",
    "OFFER_DEACTIVATED",
    "OFFER_DELETED",
  ],
  access: [
    "USER_SIGNED_IN",
    "USER_SIGNED_OUT",
    "USER_CREATED",
    "USER_UPDATED",
    "PASSWORD_CHANGED",
    "PASSWORD_RESET_BY_ADMIN",
    "SETTINGS_UPDATED",
  ],
};

/** Turns an action code into something the owner can read. */
function describe(action: string): string {
  const readable: Record<string, string> = {
    CASH_RECORDED: "Recorded a cash payment",
    MPESA_PAYMENT_CONFIRMED: "M-Pesa payment confirmed",
    MPESA_PAYMENT_FAILED: "M-Pesa payment failed",
    MPESA_PAYMENT_CANCELLED: "Customer cancelled at the PIN prompt",
    MPESA_CALLBACK_ORPHANED: "M-Pesa callback with no matching payment",
    MPESA_CALLBACK_MALFORMED: "Unreadable M-Pesa callback",
    JOB_SETTLED: "Job fully paid and receipt issued",
    JOB_CREATED: "Logged a car in",
    JOB_SELF_DECLARED: "Customer declared their own services",
    JOB_SERVICE_ENDED: "Marked the wash finished",
    JOB_CANCELLED: "Cancelled a job",
    JOB_ITEMS_ADDED: "Added services to a job",
    JOB_ITEM_REMOVED: "Removed a service from a job",
    SERVICE_CREATED: "Created a service",
    SERVICE_UPDATED: "Edited a service",
    SERVICE_PRICE_CHANGED: "Changed a service price",
    SERVICE_DEACTIVATED: "Deactivated a service",
    SERVICE_DELETED: "Deleted a service",
    OFFER_CREATED: "Created an offer",
    OFFER_UPDATED: "Edited an offer",
    OFFER_PRICE_CHANGED: "Changed an offer price",
    OFFER_DEACTIVATED: "Deactivated an offer",
    OFFER_DELETED: "Deleted an offer",
    USER_SIGNED_IN: "Signed in",
    USER_SIGNED_OUT: "Signed out",
    USER_CREATED: "Created a staff account",
    USER_UPDATED: "Edited a staff account",
    PASSWORD_CHANGED: "Changed their own password",
    PASSWORD_RESET_BY_ADMIN: "Reset another user's password",
    SETTINGS_UPDATED: "Changed system settings",
  };

  return readable[action] ?? action.replace(/_/g, " ").toLowerCase();
}

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);

  const limit = Math.min(Number(searchParams.get("limit") ?? 50), 200);
  const cursor = searchParams.get("cursor");

  const where: Record<string, unknown> = {};

  // ── Date range ──────────────────────────────────────
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if (from || to) {
    const createdAt: Record<string, Date> = {};
    if (from) createdAt.gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      createdAt.lte = end;
    }
    where.createdAt = createdAt;
  }

  // ── Action, or a named group of actions ─────────────
  const action = searchParams.get("action");
  const group = searchParams.get("group");

  if (action) {
    where.action = action;
  } else if (group && ACTION_GROUPS[group]) {
    where.action = { in: ACTION_GROUPS[group] };
  }

  // ── Entity ──────────────────────────────────────────
  const entityType = searchParams.get("entityType");
  if (entityType) where.entityType = entityType;

  const entityId = searchParams.get("entityId");
  if (entityId) where.entityId = entityId;

  // ── Who ─────────────────────────────────────────────
  const userId = searchParams.get("userId");
  if (userId) where.userId = userId;

  // System-generated entries (M-Pesa callbacks) have no user
  if (searchParams.get("systemOnly") === "true") {
    where.userId = null;
  }

  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      details: true,
      createdAt: true,
      user: { select: { id: true, name: true, role: true } },
    },
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  return NextResponse.json({
    logs: page.map((row) => ({
      id: row.id,
      action: row.action,
      description: describe(row.action),
      entityType: row.entityType,
      entityId: row.entityId,
      details: row.details,
      createdAt: row.createdAt,
      // null actor = the system, usually an M-Pesa callback
      user: row.user ?? null,
    })),
    nextCursor: hasMore ? page[page.length - 1].id : null,
    groups: Object.keys(ACTION_GROUPS),
  });
}