// lib/pricing.ts

/**
 * Money validation shared by services and offers. Previously lived
 * in the services route, which meant other routes imported a
 * validator from a route file — fine until one of them moves.
 */

/** Reject NaN, negatives, and sub-cent precision. */
export function priceProblem(value: unknown): string | null {
  const price = Number(value);

  if (!Number.isFinite(price)) return "Enter a valid price";
  if (price < 0) return "Price can't be negative";
  if (price > 1_000_000) return "That price looks wrong";
  if (Math.round(price * 100) !== price * 100) {
    return "Price can have at most 2 decimal places";
  }

  return null;
}

/**
 * Kenyan car wash prices are whole shillings, so a discount lands on
 * one. The UI previews with this same function — a preview that
 * disagrees with what gets saved is worse than no preview.
 */
export function applyDiscount(basePrice: number, percent: number): number {
  return Math.round(basePrice * (1 - percent / 100));
}

export function percentProblem(value: unknown): string | null {
  const percent = Number(value);

  if (!Number.isFinite(percent)) return "Enter a discount percentage";
  if (percent <= 0 || percent >= 100) {
    return "Discount must be between 1 and 99 percent";
  }

  return null;
}