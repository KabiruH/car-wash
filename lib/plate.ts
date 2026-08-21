/**
 * Plate normalization — the single source of truth.
 *
 * EVERY write path must call normalizePlate() before touching the DB:
 *   - customer entry at /pay
 *   - attendant job creation
 *   - (later) ANPR barrier camera reads
 *
 * If these ever disagree, a paid customer gets refused at the gate.
 */

/** "kda 123a" -> "KDA123A" */
export function normalizePlate(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, ""); // strip spaces, dashes, dots
}

/** "KDA123A" -> "KDA 123A" — display only, never stored */
export function formatPlate(plate: string): string {
  const normalized = normalizePlate(plate);
  // Standard civilian format: 3 letters, 3 digits, 1 letter
  const civilian = /^([A-Z]{3})(\d{3})([A-Z])$/.exec(normalized);
  if (civilian) return `${civilian[1]} ${civilian[2]}${civilian[3]}`;

  // Older format: 3 letters + up to 3 digits
  const legacy = /^([A-Z]{3})(\d{1,3})$/.exec(normalized);
  if (legacy) return `${legacy[1]} ${legacy[2]}`;

  return normalized;
}

/**
 * Deliberately permissive: government (GK), diplomatic (CD), military,
 * and county plates all break the civilian pattern, and a customer
 * standing in the bay must never be blocked by a regex.
 * We validate shape, not authority.
 */
export function isPlausiblePlate(input: string): boolean {
  const p = normalizePlate(input);
  if (p.length < 4 || p.length > 10) return false;
  if (!/[A-Z]/.test(p)) return false; // must contain at least one letter
  if (!/\d/.test(p)) return false; // and at least one digit
  return /^[A-Z0-9]+$/.test(p);
}

export function plateError(input: string): string | null {
  const raw = input.trim();
  if (!raw) return "Enter the number plate";
  if (!isPlausiblePlate(raw)) return "That doesn't look like a number plate";
  return null;
}