// lib/jobs.ts

import { prisma } from "@/lib/prisma";
import { normalizePlate } from "@/lib/plate";
import { getOpenJobWindowMs, getSetting } from "@/lib/settings";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Everything that resolves a plate to a bill lives here, so the
 * /pay lookup, the attendant duplicate guard, and (later) the exit
 * barrier all answer the same question the same way.
 */

export const OPEN_STATUSES = ["IN_SERVICE", "AWAITING_PAYMENT"] as const;

export const JOB_INCLUDE = {
  vehicle: true,
  items: {
    include: { service: true, offer: true },
    orderBy: { createdAt: "asc" },
  },
  payments: {
    // raw_callback is reconciliation evidence, not display data —
    // keep it out of every job render
    select: {
      id: true,
      method: true,
      amount: true,
      status: true,
      mpesaReceiptNumber: true,
      paidAt: true,
      recordedById: true,
      parentPaymentId: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  },
  createdBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
} satisfies Prisma.JobInclude;

export type FullJob = Prisma.JobGetPayload<{ include: typeof JOB_INCLUDE }>;

// ─────────────────────────────────────────────────────────
// Lookups
// ─────────────────────────────────────────────────────────

/**
 * The open job for a plate, or null.
 * "Open" = not closed AND created inside the configured window.
 * A customer who returns the next morning starts a fresh job.
 */
export async function getOpenJobForPlate(
  plate: string
): Promise<FullJob | null> {
  const since = new Date(Date.now() - (await getOpenJobWindowMs()));

  return prisma.job.findFirst({
    where: {
      vehicle: { plateNumber: normalizePlate(plate) },
      status: { in: [...OPEN_STATUSES] },
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    include: JOB_INCLUDE,
  });
}

export async function getJobById(id: string): Promise<FullJob | null> {
  return prisma.job.findUnique({ where: { id }, include: JOB_INCLUDE });
}

/** Vehicles are created on first sight — customers never register. */
export async function upsertVehicle(plate: string, phone?: string | null) {
  const plateNumber = normalizePlate(plate);

  return prisma.vehicle.upsert({
    where: { plateNumber },
    create: { plateNumber, lastPhone: phone ?? null },
    update: phone ? { lastPhone: phone } : {},
  });
}

// ─────────────────────────────────────────────────────────
// Numbering
// ─────────────────────────────────────────────────────────

type TxClient = Prisma.TransactionClient;

/**
 * Atomic counter held in the settings table. The row lock taken by
 * the UPDATE is held until the surrounding transaction commits, so
 * two attendants tapping "New job" at once can't collide.
 */
async function nextSequence(tx: TxClient, key: string): Promise<number> {
  // Single upsert-and-increment. LAST_INSERT_ID() carries the new
  // value back on the session, which saves a separate read, and the
  // row lock still holds until the surrounding transaction commits.
  await tx.$executeRaw`
    INSERT INTO settings (id, \`key\`, value, updated_at)
    VALUES (${crypto.randomUUID()}, ${key}, LAST_INSERT_ID(1), NOW())
    ON DUPLICATE KEY UPDATE value = LAST_INSERT_ID(CAST(value AS UNSIGNED) + 1)
  `;

  const rows = await tx.$queryRaw<{ seq: bigint }[]>`
    SELECT LAST_INSERT_ID() AS seq
  `;

  return Number(rows[0]?.seq ?? 1);
}

/** CR-2026-00341 */
export async function generateJobNumber(tx: TxClient): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = await getSetting("job_prefix", "CR");
  const seq = await nextSequence(tx, `job_seq_${year}`);
  return `${prefix}-${year}-${String(seq).padStart(5, "0")}`;
}

/** RCP-2026-00341 */
export async function generateReceiptNumber(tx: TxClient): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = await getSetting("receipt_prefix", "RCP");
  const seq = await nextSequence(tx, `receipt_seq_${year}`);
  return `${prefix}-${year}-${String(seq).padStart(5, "0")}`;
}

// ─────────────────────────────────────────────────────────
// Totals
// ─────────────────────────────────────────────────────────

export type JobTotals = {
  total: number;
  paid: number;
  balance: number;
};

/**
 * Structural minimum rather than FullJob — callers that select only
 * what they need (the vehicle history route, for one) shouldn't have
 * to fetch vehicle/createdBy/closedBy just to satisfy a type.
 */
type Totalable = {
  items: { priceAtPurchase: Prisma.Decimal | number | string }[];
  payments: { status: string; amount: Prisma.Decimal | number | string }[];
};

/** Only PAID payments count. Pending STK pushes are not money. */
export function computeTotals(job: Totalable): JobTotals {
  const total = job.items.reduce(
    (sum, item) => sum + Number(item.priceAtPurchase),
    0
  );

  const paid = job.payments
    .filter((payment) => payment.status === "PAID")
    .reduce((sum, payment) => sum + Number(payment.amount), 0);

  return { total, paid, balance: Math.max(0, total - paid) };
}

export function itemLabel(item: {
  service?: { name: string } | null;
  offer?: { name: string } | null;
}): string {
  return item.service?.name ?? item.offer?.name ?? "Service";
}

// ─────────────────────────────────────────────────────────
// Serialization
// ─────────────────────────────────────────────────────────

/** Prisma Decimal must never reach JSON.stringify untouched. */
export function serializeJob(job: FullJob) {
  const totals = computeTotals(job);

  return {
    id: job.id,
    jobNumber: job.jobNumber,
    plateNumber: job.vehicle.plateNumber,
    customerPhone: job.customerPhone,
    status: job.status,
    initiatedBy: job.initiatedBy,
    hasStaffAdditions: job.hasStaffAdditions,
    staffNote: job.staffNote,
    createdBy: job.createdBy,
    closedBy: job.closedBy,
    serviceEndedAt: job.serviceEndedAt,
    closedAt: job.closedAt,
    createdAt: job.createdAt,
    items: job.items.map((item) => ({
      id: item.id,
      name: itemLabel(item),
      price: item.priceAtPurchase.toString(),
      addedByStaff: item.addedById !== null,
    })),
    payments: job.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      amount: payment.amount.toString(),
      status: payment.status,
      mpesaReceiptNumber: payment.mpesaReceiptNumber,
      paidAt: payment.paidAt,
    })),
    total: totals.total.toFixed(2),
    paid: totals.paid.toFixed(2),
    balance: totals.balance.toFixed(2),
  };
}