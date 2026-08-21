// components/site-chrome.tsx

import Link from "next/link";
import { Brand } from "@/components/brand";

/**
 * Public chrome — marketing page and receipts.
 *
 * The /pay flow gets the header but NOT the nav: a customer standing
 * next to a dripping car is mid-task, and links out of that task are
 * a way to lose them. Same reason there's no footer there.
 */

export function SiteHeader({
  variant = "full",
  invert = false,
}: {
  variant?: "full" | "minimal";
  invert?: boolean;
}) {
  return (
    <header
      className={`border-b ${
        invert ? "border-white/10" : "border-steel/25"
      }`}
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
        <Brand size="sm" invert={invert} href={variant === "full" ? "/" : null} />

        {variant === "full" && (
          <nav className="flex items-center gap-5 text-sm">
            <Link
              href="/#services"
              className={invert ? "text-steel hover:text-foam" : "text-deep/70 hover:text-deep"}
            >
              Services
            </Link>
            <Link
              href="/#find-us"
              className={invert ? "text-steel hover:text-foam" : "text-deep/70 hover:text-deep"}
            >
              Find us
            </Link>
            <Link href="/pay" className="btn btn-primary !min-h-10 !px-4 text-sm">
              Pay
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-steel/25 bg-foam">
      <div className="mx-auto max-w-5xl px-5 py-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <Brand size="sm" />

          <div className="grid gap-6 text-sm sm:grid-cols-2 sm:gap-12">
            <div>
              <p className="font-semibold">Open</p>
              <p className="mt-1 text-deep/70">
                Mon–Sat 7:00–19:00
                <br />
                Sun 8:00–17:00
              </p>
            </div>

            <div>
              <p className="font-semibold">Pay</p>
              <p className="mt-1 text-deep/70">
                Scan any sticker at the wash,
                <br />
                or{" "}
                <Link href="/pay" className="underline">
                  tap here
                </Link>
                .
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-steel/25 pt-6 text-xs text-deep/60 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Clean Republiq Auto Wash</p>
          {/* Not in the nav on purpose — staff bookmark it */}
          <Link href="/login" className="hover:text-deep">
            Staff sign in
          </Link>
        </div>
      </div>
    </footer>
  );
}