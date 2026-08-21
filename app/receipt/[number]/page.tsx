// app/receipt/[number]/page.tsx

import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getJobById } from "@/lib/jobs";
import { buildReceipt } from "@/lib/receipts";
import { formatKES, formatPhone } from "@/lib/format";
import { PrintButton } from "./print-button";

/**
 * PUBLIC — the customer's copy, linked from the pay page and
 * reachable from any receipt number.
 *
 * Rendered server-side straight from the database rather than through
 * the API, so it loads in one round trip on a phone with two bars of
 * signal. Styled to print cleanly on a thermal or A4 printer, which
 * is how the cashier reprints one.
 */

export const dynamic = "force-dynamic";

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ number: string }>;
}) {
  const { number } = await params;
  const identifier = decodeURIComponent(number);

  const record = await prisma.receipt.findFirst({
    where: { OR: [{ receiptNumber: identifier }, { jobId: identifier }] },
    select: { receiptNumber: true, issuedAt: true, jobId: true },
  });

  if (!record) notFound();

  const job = await getJobById(record.jobId);
  if (!job) notFound();

  const receipt = await buildReceipt(
    job,
    record.receiptNumber,
    record.issuedAt
  );

  // Same masking rule as the API: receipt numbers are sequential and
  // therefore guessable, so the phone number stays partly hidden.
  const maskedPhone = receipt.job.customerPhone
    ? `${receipt.job.customerPhone.slice(0, 6)}***${receipt.job.customerPhone.slice(-3)}`
    : null;

  return (
    <main className="min-h-screen bg-foam px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-sm rounded-2xl bg-white p-6 shadow-sm print:max-w-none print:rounded-none print:shadow-none">
        {/* Header */}
        <header className="border-b border-dashed border-steel/40 pb-4 text-center">
          <h1 className="text-lg font-bold">{receipt.business.name}</h1>
          {receipt.business.location && (
            <p className="text-sm text-ink/60">{receipt.business.location}</p>
          )}
          {receipt.business.phone && (
            <p className="text-sm text-ink/60">
              {formatPhone(receipt.business.phone)}
            </p>
          )}
        </header>

        {/* Meta */}
        <dl className="grid grid-cols-2 gap-y-2 py-4 text-sm">
          <dt className="text-ink/60">Receipt</dt>
          <dd className="text-right font-mono font-semibold">
            {receipt.receiptNumber}
          </dd>

          <dt className="text-ink/60">Job</dt>
          <dd className="text-right font-mono">{receipt.job.jobNumber}</dd>

          <dt className="text-ink/60">Vehicle</dt>
          <dd className="text-right font-bold">{receipt.job.plateNumber}</dd>

          <dt className="text-ink/60">Date</dt>
          <dd className="text-right">
            {new Intl.DateTimeFormat("en-GB", {
              timeZone: "Africa/Nairobi",
              dateStyle: "medium",
              timeStyle: "short",
            }).format(receipt.issuedAt)}
          </dd>

          {maskedPhone && (
            <>
              <dt className="text-ink/60">Phone</dt>
              <dd className="text-right font-mono">{maskedPhone}</dd>
            </>
          )}
        </dl>

        {/* Items */}
        <table className="w-full border-t border-dashed border-steel/40 pt-2 text-sm">
          <tbody>
            {receipt.items.map((item, index) => (
              <tr key={`${item.name}-${index}`}>
                <td className="py-2 pr-3">{item.name}</td>
                <td className="py-2 text-right font-semibold whitespace-nowrap">
                  {formatKES(item.price)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Total */}
        <div className="mt-2 flex items-center justify-between border-t border-dashed border-steel/40 pt-3 text-base font-bold">
          <span>Total</span>
          <span>{formatKES(receipt.total)}</span>
        </div>

        {/* Payments */}
        <ul className="mt-4 space-y-2 border-t border-dashed border-steel/40 pt-3 text-sm">
          {receipt.payments.map((payment, index) => (
            <li key={index} className="flex items-start justify-between gap-3">
              <span>
                <span className="block">
                  {payment.method === "MPESA" ? "M-Pesa" : "Cash"}
                </span>
                {payment.reference && (
                  <span className="block font-mono text-xs text-ink/60">
                    {payment.reference}
                  </span>
                )}
                {payment.recordedBy && (
                  <span className="block text-xs text-ink/60">
                    Received by {payment.recordedBy}
                  </span>
                )}
              </span>
              <span className="shrink-0 font-semibold">
                {formatKES(payment.amount)}
              </span>
            </li>
          ))}
        </ul>

        {receipt.status === "PART_PAID" && (
          <p className="mt-4 rounded-lg bg-plate/25 px-3 py-2 text-center text-sm font-semibold">
            Balance outstanding: {formatKES(receipt.balance)}
          </p>
        )}

        <p className="mt-6 border-t border-dashed border-steel/40 pt-4 text-center text-xs text-ink/50">
          Thank you — see you next time.
        </p>

        <div className="mt-6 print:hidden">
          <PrintButton />
        </div>
      </div>
    </main>
  );
}