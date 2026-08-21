// app/api/jobs/[id]/route.ts

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/api-auth";
import { computeTotals, getJobById, serializeJob } from "@/lib/jobs";
import { normalizePhone } from "@/lib/format";

/**
 * GET   /api/jobs/:id
 * PATCH /api/jobs/:id   { action: "END_SERVICE" | "CANCEL", ... }
 *
 * END_SERVICE locks the bill and moves the job to AWAITING_PAYMENT.
 * CANCEL is for cars that leave without service — refused once any
 * money has been taken, because that's a refund, not a cancellation.
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const job = await getJobById(id);

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({ job: serializeJob(job) });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  let body: {
    action?: string;
    phone?: string;
    note?: string;
    reason?: string;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const job = await getJobById(id);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (job.status === "COMPLETED" || job.status === "CANCELLED") {
    return NextResponse.json(
      { error: "This job is already closed" },
      { status: 409 }
    );
  }

  switch (body.action) {
    // ── Wash finished; bill is now fixed ──────────────────
    case "END_SERVICE": {
      if (job.status !== "IN_SERVICE") {
        return NextResponse.json(
          { error: "This job isn't in service" },
          { status: 409 }
        );
      }

      if (job.items.length === 0) {
        return NextResponse.json(
          { error: "Add at least one service before ending the wash" },
          { status: 400 }
        );
      }

      let phone = job.customerPhone;
      if (body.phone) {
        phone = normalizePhone(body.phone);
        if (!phone) {
          return NextResponse.json(
            { error: "Enter a valid Safaricom number" },
            { status: 400 }
          );
        }
        await prisma.vehicle.update({
          where: { id: job.vehicleId },
          data: { lastPhone: phone },
        });
      }

      await prisma.$transaction([
        prisma.job.update({
          where: { id },
          data: {
            status: "AWAITING_PAYMENT",
            serviceEndedAt: new Date(),
            customerPhone: phone,
          },
        }),
        prisma.auditLog.create({
          data: {
            userId: auth.session.userId,
            action: "JOB_SERVICE_ENDED",
            entityType: "Job",
            entityId: id,
            details: { total: computeTotals(job).total },
          },
        }),
      ]);
      break;
    }

    // ── Car left, no service rendered ─────────────────────
    case "CANCEL": {
      const { paid } = computeTotals(job);
      if (paid > 0) {
        return NextResponse.json(
          {
            error:
              "Money has already been received on this job. Refunds are handled outside the system.",
          },
          { status: 409 }
        );
      }

      await prisma.$transaction([
        prisma.job.update({
          where: { id },
          data: {
            status: "CANCELLED",
            closedById: auth.session.userId,
            closedAt: new Date(),
            staffNote: body.reason?.trim() || job.staffNote,
          },
        }),
        prisma.auditLog.create({
          data: {
            userId: auth.session.userId,
            action: "JOB_CANCELLED",
            entityType: "Job",
            entityId: id,
            details: { reason: body.reason ?? null },
          },
        }),
      ]);
      break;
    }

    // ── Attach or correct the customer's phone ────────────
    case "SET_PHONE": {
      const phone = normalizePhone(body.phone ?? "");
      if (!phone) {
        return NextResponse.json(
          { error: "Enter a valid Safaricom number" },
          { status: 400 }
        );
      }

      await prisma.$transaction([
        prisma.job.update({ where: { id }, data: { customerPhone: phone } }),
        prisma.vehicle.update({
          where: { id: job.vehicleId },
          data: { lastPhone: phone },
        }),
      ]);
      break;
    }

    case "SET_NOTE": {
      await prisma.job.update({
        where: { id },
        data: { staffNote: body.note?.trim() || null },
      });
      break;
    }

    default:
      return NextResponse.json(
        { error: "Unknown action" },
        { status: 400 }
      );
  }

  const updated = await getJobById(id);
  return NextResponse.json({ job: updated ? serializeJob(updated) : null });
}