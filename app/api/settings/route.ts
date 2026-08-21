// app/api/settings/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/api-auth";
import { invalidateSettings } from "@/lib/settings";
import { normalizePhone } from "@/lib/format";

/**
 * GET   /api/settings   staff (business details appear on receipts)
 * PATCH /api/settings   admin
 *
 * Only whitelisted keys are writable. The settings table also holds
 * machine-managed rows — job_seq_2026, receipt_seq_2026 — and an
 * admin editing a sequence counter through this endpoint would
 * duplicate receipt numbers.
 */

type Field = {
  label: string;
  type: "text" | "phone" | "number";
  min?: number;
  max?: number;
  fallback: string;
};

const EDITABLE: Record<string, Field> = {
  business_name: {
    label: "Business name",
    type: "text",
    fallback: "Clean Republiq Auto Wash",
  },
  business_phone: {
    label: "Business phone",
    type: "phone",
    fallback: "",
  },
  business_location: {
    label: "Location",
    type: "text",
    fallback: "Nairobi",
  },
  open_job_window_hours: {
    label: "Open job window (hours)",
    type: "number",
    min: 1,
    max: 24,
    fallback: "6",
  },
  receipt_footer: {
    label: "Receipt footer note",
    type: "text",
    fallback: "",
  },
};

/**
 * Prefixes that are managed by the system. Never returned, never
 * writable — a hand-edited counter means duplicate job numbers.
 */
const MANAGED_PREFIXES = ["job_seq_", "receipt_seq_"];

function isManaged(key: string): boolean {
  return MANAGED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export async function GET() {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const rows = await prisma.setting.findMany({
    select: { key: true, value: true, updatedAt: true },
  });

  const stored = new Map(rows.map((row) => [row.key, row]));

  // Return the full editable set with fallbacks, so the admin form
  // renders every field whether or not a row exists yet
  const settings = Object.entries(EDITABLE).map(([key, field]) => ({
    key,
    label: field.label,
    type: field.type,
    value: stored.get(key)?.value ?? field.fallback,
    updatedAt: stored.get(key)?.updatedAt ?? null,
  }));

  return NextResponse.json({ settings });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let body: Record<string, string>;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const updates: { key: string; value: string }[] = [];

  for (const [key, raw] of Object.entries(body)) {
    if (isManaged(key)) {
      return NextResponse.json(
        { error: `"${key}" is managed by the system and can't be edited` },
        { status: 403 }
      );
    }

    const field = EDITABLE[key];
    if (!field) {
      return NextResponse.json(
        { error: `Unknown setting: ${key}` },
        { status: 400 }
      );
    }

    const value = String(raw ?? "").trim();

    if (field.type === "phone") {
      // Empty is allowed — not every business publishes a number
      if (value) {
        const msisdn = normalizePhone(value);
        if (!msisdn) {
          return NextResponse.json(
            { error: `${field.label}: enter a valid Safaricom number` },
            { status: 400 }
          );
        }
        updates.push({ key, value: msisdn });
        continue;
      }
    }

    if (field.type === "number") {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) {
        return NextResponse.json(
          { error: `${field.label}: enter a number` },
          { status: 400 }
        );
      }
      if (field.min !== undefined && parsed < field.min) {
        return NextResponse.json(
          { error: `${field.label}: minimum is ${field.min}` },
          { status: 400 }
        );
      }
      if (field.max !== undefined && parsed > field.max) {
        return NextResponse.json(
          { error: `${field.label}: maximum is ${field.max}` },
          { status: 400 }
        );
      }
      updates.push({ key, value: String(parsed) });
      continue;
    }

    if (field.type === "text" && value.length > 200) {
      return NextResponse.json(
        { error: `${field.label}: keep it under 200 characters` },
        { status: 400 }
      );
    }

    updates.push({ key, value });
  }

  if (updates.length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  // Capture the before-state for the audit trail. Changing the open
  // job window changes how the whole plate lookup behaves, so it
  // needs to be traceable.
  const before = await prisma.setting.findMany({
    where: { key: { in: updates.map((update) => update.key) } },
    select: { key: true, value: true },
  });

  const previous = Object.fromEntries(
    before.map((row) => [row.key, row.value])
  );

  await prisma.$transaction(
    updates.map((update) =>
      prisma.setting.upsert({
        where: { key: update.key },
        create: update,
        update: { value: update.value },
      })
    )
  );

  invalidateSettings();

  await prisma.auditLog.create({
    data: {
      userId: auth.session.userId,
      action: "SETTINGS_UPDATED",
      entityType: "Setting",
      entityId: updates.map((update) => update.key).join(","),
      details: {
        changes: updates.map((update) => ({
          key: update.key,
          from: previous[update.key] ?? null,
          to: update.value,
        })),
      },
    },
  });

  return NextResponse.json({
    updated: updates.map((update) => update.key),
  });
}