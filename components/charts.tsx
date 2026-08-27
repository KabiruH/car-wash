// components/charts.tsx

"use client";

/**
 * Hand-rolled SVG/CSS charts, no charting library.
 *
 * Recharts would be ~100KB gzipped for four simple shapes, and the
 * owner opens this on a phone, sometimes on mobile data.
 *
 * Bar heights are computed in PIXELS, not percentages. A percentage
 * height resolves against the parent's height, and a flex column
 * sized by its content has no definite height — so the bars collapse
 * to nothing. Pixels are deterministic.
 *
 * Every chart carries its numbers as text as well as shape: colour
 * alone shouldn't have to carry the meaning.
 */

const PALETTE = {
  rinse: "var(--color-rinse)",
  plate: "var(--color-plate)",
  deep: "var(--color-deep)",
  steel: "var(--color-steel)",
};

const BAR_AREA_PX = 140;

/** Short money for axis labels: 3830 -> "3.8k" */
function compact(value: number): string {
  if (value === 0) return "";
  if (value < 1000) return String(Math.round(value));
  if (value < 10000) return `${(value / 1000).toFixed(1)}k`;
  return `${Math.round(value / 1000)}k`;
}

// ─────────────────────────────────────────────────────────
// Donut — two-way splits
// ─────────────────────────────────────────────────────────

export function Donut({
  segments,
  centreLabel,
  centreValue,
}: {
  segments: { label: string; value: number; color: string }[];
  centreLabel: string;
  centreValue: string;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);

  const radius = 60;
  const circumference = 2 * Math.PI * radius;

  let consumed = 0;

  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg
        viewBox="0 0 160 160"
        className="h-36 w-36 shrink-0 -rotate-90"
        role="img"
        aria-label={segments
          .map((segment) => `${segment.label}: ${segment.value}`)
          .join(", ")}
      >
        {/* Track, so an empty day still reads as a chart */}
        <circle
          cx="80"
          cy="80"
          r={radius}
          fill="none"
          stroke="var(--color-steel)"
          strokeOpacity="0.25"
          strokeWidth="20"
        />

        {total > 0 &&
          segments.map((segment) => {
            const fraction = segment.value / total;
            const dash = fraction * circumference;
            const offset = -consumed * circumference;
            consumed += fraction;

            return (
              <circle
                key={segment.label}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={segment.color}
                strokeWidth="20"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={offset}
              />
            );
          })}
      </svg>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-deep/60">
          {centreLabel}
        </p>
        <p className="font-display text-2xl font-extrabold tabular-nums">
          {centreValue}
        </p>

        <ul className="mt-3 space-y-1.5">
          {segments.map((segment) => (
            <li key={segment.label} className="flex items-center gap-2 text-sm">
              <span
                className="h-3 w-3 shrink-0 rounded-sm"
                style={{ background: segment.color }}
              />
              <span className="text-deep/70">{segment.label}</span>
              <span className="ml-auto font-semibold tabular-nums">
                {total > 0
                  ? `${Math.round((segment.value / total) * 100)}%`
                  : "—"}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Stacked bars
// ─────────────────────────────────────────────────────────

export function StackedBars({
  data,
  valueFormat = compact,
}: {
  data: { label: string; segments: { value: number; color: string }[] }[];
  valueFormat?: (value: number) => string;
}) {
  const totals = data.map((entry) =>
    entry.segments.reduce((sum, segment) => sum + segment.value, 0)
  );
  const peak = Math.max(...totals, 1);
  const empty = totals.every((total) => total === 0);

  return (
    <div>
      <div className="flex items-end gap-2" style={{ height: BAR_AREA_PX + 24 }}>
        {data.map((entry, index) => {
          const total = totals[index];
          // Pixels, not percentages — see the note at the top
          const barHeight = total > 0 ? (total / peak) * BAR_AREA_PX : 0;

          return (
            <div
              key={entry.label}
              className="flex flex-1 flex-col items-center justify-end gap-1"
            >
              <span className="text-[0.65rem] font-semibold tabular-nums text-deep/60">
                {valueFormat(total)}
              </span>

              <div
                className="flex w-full flex-col-reverse overflow-hidden rounded-t-md"
                style={{
                  height: Math.max(barHeight, total > 0 ? 4 : 2),
                  background: total > 0 ? "transparent" : "var(--color-steel)",
                  opacity: total > 0 ? 1 : 0.25,
                }}
                role="img"
                aria-label={`${entry.label}: ${total}`}
              >
                {total > 0 &&
                  entry.segments.map((segment, segmentIndex) => (
                    <div
                      key={segmentIndex}
                      style={{
                        background: segment.color,
                        height: `${(segment.value / total) * barHeight}px`,
                      }}
                    />
                  ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex gap-2">
        {data.map((entry) => (
          <span
            key={entry.label}
            className="flex-1 text-center text-[0.65rem] font-semibold uppercase text-deep/50"
          >
            {entry.label}
          </span>
        ))}
      </div>

      {empty && (
        <p className="mt-3 text-center text-xs text-deep/50">
          Nothing recorded in this period yet.
        </p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Horizontal bars
// ─────────────────────────────────────────────────────────

export function HorizontalBars({
  data,
}: {
  data: { label: string; value: number; display: string; meta?: string }[];
}) {
  const peak = Math.max(...data.map((entry) => entry.value), 1);

  return (
    <ul className="space-y-3">
      {data.map((entry) => (
        <li key={entry.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">
              {entry.label}
              {entry.meta && (
                <span className="ml-2 text-xs text-deep/50">{entry.meta}</span>
              )}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {entry.display}
            </span>
          </div>

          <div className="h-2.5 overflow-hidden rounded-full bg-steel/20">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max((entry.value / peak) * 100, 1)}%`,
                background: PALETTE.rinse,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ─────────────────────────────────────────────────────────
// Hour strip — when cars arrive
// ─────────────────────────────────────────────────────────

export function HourStrip({
  data,
  openFrom = 6,
  openTo = 20,
}: {
  data: { hour: number; count: number }[];
  openFrom?: number;
  openTo?: number;
}) {
  // Trimmed to opening hours: fourteen bars read better than
  // twenty-four, ten of which are always empty
  const visible = data.filter(
    (entry) => entry.hour >= openFrom && entry.hour <= openTo
  );

  const peak = Math.max(...visible.map((entry) => entry.count), 1);
  const anyCars = visible.some((entry) => entry.count > 0);

  const busiest = visible.reduce(
    (best, entry) => (entry.count > best.count ? entry : best),
    visible[0] ?? { hour: 0, count: 0 }
  );

  const label = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

  return (
    <div>
      {anyCars && (
        <p className="mb-3 text-sm">
          Busiest at{" "}
          <strong className="font-display text-base">
            {label(busiest.hour)}
          </strong>{" "}
          <span className="text-deep/60">
            — {busiest.count} car{busiest.count === 1 ? "" : "s"}
          </span>
        </p>
      )}

      {/* Counts sit above their bars, so the reader never has to
          estimate a height against an invisible axis */}
      <div className="flex items-end gap-1" style={{ height: 104 }}>
        {visible.map((entry) => {
          const isBusiest = entry.hour === busiest.hour && entry.count > 0;

          return (
            <div
              key={entry.hour}
              className="flex flex-1 flex-col items-center justify-end gap-1"
              title={`${label(entry.hour)} — ${entry.count} car${
                entry.count === 1 ? "" : "s"
              }`}
            >
              {entry.count > 0 && (
                <span className="text-[0.6rem] font-bold tabular-nums text-deep/70">
                  {entry.count}
                </span>
              )}

              <div
                className="w-full rounded-sm"
                style={{
                  height: Math.max((entry.count / peak) * 72, entry.count > 0 ? 4 : 2),
                  background: isBusiest ? PALETTE.rinse : PALETTE.steel,
                  opacity: entry.count > 0 ? 1 : 0.3,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Every third hour labelled — enough to locate a bar without
          crowding the axis */}
      <div className="mt-1 flex gap-1">
        {visible.map((entry, index) => (
          <span
            key={entry.hour}
            className={`flex-1 text-center text-[0.6rem] font-semibold tabular-nums ${
              entry.hour === busiest.hour && entry.count > 0
                ? "text-ink"
                : "text-deep/40"
            }`}
          >
            {index % 3 === 0 || (entry.hour === busiest.hour && entry.count > 0)
              ? String(entry.hour).padStart(2, "0")
              : ""}
          </span>
        ))}
      </div>

      {!anyCars && (
        <p className="mt-3 text-center text-xs text-deep/50">
          No cars recorded in the last 7 days.
        </p>
      )}
    </div>
  );
}

export { PALETTE, compact };