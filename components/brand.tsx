// components/brand.tsx

import Image from "next/image";
import Link from "next/link";

/**
 * One lockup, used everywhere. The logo is a raster file, so it gets
 * fixed dimensions and a rounded mask rather than being stretched to
 * fit whatever container it lands in.
 */

type Size = "sm" | "md";

const DIMENSIONS: Record<Size, number> = { sm: 32, md: 44 };

export function Brand({
  size = "md",
  href = "/",
  invert = false,
  showName = true,
}: {
  size?: Size;
  href?: string | null;
  invert?: boolean;
  showName?: boolean;
}) {
  const px = DIMENSIONS[size];

  const content = (
    <span className="flex items-center gap-3">
      <Image
        src="/logo.jpg"
        alt="Clean Republiq Auto Wash"
        width={px}
        height={px}
        priority
        className="rounded-lg object-cover"
        style={{ width: px, height: px }}
      />

      {showName && (
        <span
          className={`font-display font-extrabold leading-tight tracking-tight ${
            size === "sm" ? "text-sm" : "text-base"
          } ${invert ? "text-foam" : "text-ink"}`}
        >
          Clean Republiq
          <span
            className={`block text-[0.65rem] font-semibold uppercase tracking-[0.18em] ${
              invert ? "text-steel" : "text-deep/60"
            }`}
          >
            Auto Wash
          </span>
        </span>
      )}
    </span>
  );

  if (!href) return content;

  return (
    <Link href={href} className="inline-flex">
      {content}
    </Link>
  );
}