// lib/transactions.ts

import type { Prisma } from "@/generated/prisma/client";
import { normalizePlate } from "@/lib/plate";
import { normalizePhone } from "@/lib/format";

/**
 * One filter builder shared by the transactions list and the CSV
 * export, so what the cashier sees on screen is exactly what
 * downloads. Two implementations would drift within a month.
 */

export const PAYMENT_SELECT = {
  id: true,
  method: true,
  amount: true,
  status: true,
  mpesaReceiptNumber: true,
  phoneNumber: true,
  paidAt: true,
  createdAt: true,
  parentPaymentId: true,
  recordedBy: { select: { id: true, name: true } },
  job: {
    select: {
      id: true,
      jobNumber: true,
      initiatedBy: true,
      vehicle: { select: { plateNumber: true } },
      items: {
        select: {
          service: { select: { name: true } },
          offer: { select: { name: true } },
        },
      },
      receipt: { select: { receiptNumber: true } },
    },
  },
} satisfies Prisma.PaymentSelect;

export type TransactionRow = Prisma.PaymentGetPayload<{
  select: typeof PAYMENT_SELECT;
}>;

const METHODS = ["MPESA", "CASH"] as const;
const STATUSES = ["PENDING", "PAID", "FAILED", "CANCELLED"] as const;

/** End of the selected day, not midnight at its start. */
function endOfDay(value: string): Date {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
}

export function buildPaymentWhere(
  searchParams: URLSearchParams
): Prisma.PaymentWhereInput {
  const where: Prisma.PaymentWhereInput = {};
  const and: Prisma.PaymentWhereInput[] = [];

  // ── Date range ──────────────────────────────────────
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: endOfDay(to) } : {}),
    };
  }

  // ── Method / status ─────────────────────────────────
  const method = searchParams.get("method");
  if (method && METHODS.includes(method as (typeof METHODS)[number])) {
    where.method = method as (typeof METHODS)[number];
  }

  const status = searchParams.get("status");
  if (status && STATUSES.includes(status as (typeof STATUSES)[number])) {
    where.status = status as (typeof STATUSES)[number];
  }

  // ── Who recorded it (cash accountability) ───────────
  const cashierId = searchParams.get("cashierId");
  if (cashierId) where.recordedById = cashierId;

  // ── Vehicle ─────────────────────────────────────────
  const plate = searchParams.get("plate");
  if (plate) {
    and.push({
      job: { vehicle: { plateNumber: normalizePlate(plate) } },
    });
  }

  // ── Free text: M-Pesa receipt, job number, or phone ──
  const query = searchParams.get("q")?.trim();
  if (query) {
    const asPhone = normalizePhone(query);

    and.push({
      OR: [
        { mpesaReceiptNumber: { contains: query.toUpperCase() } },
        { job: { jobNumber: { contains: query.toUpperCase() } } },
        { job: { vehicle: { plateNumber: { contains: normalizePlate(query) } } } },
        ...(asPhone ? [{ phoneNumber: asPhone }] : []),
      ],
    });
  }

  if (and.length) where.AND = and;

  return where;
}

export function serviceNames(row: TransactionRow): string[] {
  return row.job.items.map(
    (item) => item.service?.name ?? item.offer?.name ?? "Service"
  );
}

export function serializeTransaction(row: TransactionRow) {
  return {
    id: row.id,
    method: row.method,
    amount: row.amount.toString(),
    status: row.status,
    mpesaReceiptNumber: row.mpesaReceiptNumber,
    phoneNumber: row.phoneNumber,
    paidAt: row.paidAt,
    createdAt: row.createdAt,
    // A top-up raised by a staff addition after the first payment
    isTopUp: row.parentPaymentId !== null,
    recordedBy: row.recordedBy,
    jobId: row.job.id,
    jobNumber: row.job.jobNumber,
    plateNumber: row.job.vehicle.plateNumber,
    initiatedBy: row.job.initiatedBy,
    services: serviceNames(row),
    receiptNumber: row.job.receipt?.receiptNumber ?? null,
  };
}

// ─────────────────────────────────────────────────────────
// CSV
// ─────────────────────────────────────────────────────────

/**
 * Escapes a value for CSV and neutralises formula injection.
 * These files get opened in Excel, where a cell beginning = or +
 * is executed rather than displayed.
 */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";

  let text = String(value);

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  if (/[",\n\r]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(csvCell).join(","),
    ...rows.map((row) => row.map(csvCell).join(",")),
  ];

  // BOM so Excel reads UTF-8 rather than mangling it
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** 2026-08-21 14:30 in East Africa Time, for spreadsheets. */
export function csvDate(value: Date | null): string {
  if (!value) return "";

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(value)
    .replace(",", "");
}