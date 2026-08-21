// app/receipt/[number]/print-button.tsx

"use client";

/**
 * The one interactive bit on an otherwise server-rendered page.
 * Kept separate so the receipt itself stays a server component and
 * loads in a single round trip.
 */

export function PrintButton() {
  return (
    <button
      onClick={() => window.print()}
      className="w-full rounded-xl border-2 border-deep/20 py-3 text-sm font-semibold text-deep"
    >
      Print or save as PDF
    </button>
  );
}