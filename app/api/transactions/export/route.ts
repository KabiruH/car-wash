// app/api/transactions/export/route.ts

import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import {
  PAYMENT_SELECT,
  buildPaymentWhere,
  csvDate,
  serviceNames,
  toCsv,
} from "@/lib/transactions";

/**
 * GET /api/transactions/export?<same filters as /api/transactions>
 * Staff only. Returns a CSV download.
 *
 * Uses the identical filter builder as the list endpoint, so what
 * the cashier sees is exactly what downloads — the alternative is
 * two query implementations that quietly disagree.
 */

const MAX_ROWS = 10_000;

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const where = buildPaymentWhere(searchParams);

  const status = searchParams.get("status");
  if (!status) {
    where.status = "PAID";
  } else if (status === "ALL") {
    delete where.status;
  }

  const rows = await prisma.payment.findMany({
    where,
    orderBy: { createdAt: "asc" }, // chronological reads better in a sheet
    take: MAX_ROWS,
    select: PAYMENT_SELECT,
  });

  const csv = toCsv(
    [
      "Date",
      "Job Number",
      "Plate",
      "Services",
      "Amount (KES)",
      "Method",
      "Status",
      "M-Pesa Reference",
      "Phone",
      "Recorded By",
      "Receipt Number",
      "Logged By",
      "Top-up",
    ],
    rows.map((row) => [
      csvDate(row.paidAt ?? row.createdAt),
      row.job.jobNumber,
      row.job.vehicle.plateNumber,
      serviceNames(row).join("; "),
      Number(row.amount).toFixed(2),
      row.method,
      row.status,
      row.mpesaReceiptNumber ?? "",
      row.phoneNumber ?? "",
      row.recordedBy?.name ?? "",
      row.job.receipt?.receiptNumber ?? "",
      row.job.initiatedBy === "CUSTOMER" ? "Customer" : "Staff",
      row.parentPaymentId ? "Yes" : "",
    ])
  );

  // Name the file after the range so a folder of exports stays legible
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const range = from || to ? `-${from ?? "start"}_${to ?? "today"}` : "";
  const filename = `clean-republiq-transactions${range}.csv`;

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}