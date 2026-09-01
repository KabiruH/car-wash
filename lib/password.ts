import bcrypt from "bcryptjs";

const ROUNDS = 12;

/**
 * A precomputed hash of a value nobody will ever submit.
 * Compared against when a phone number isn't found, so a wrong
 * phone and a wrong password take the same time to fail.
 */
const DUMMY_HASH = "$2a$12$C6UzMDM.H6dfI/f/IKcEe.eS1Kx3hSHRPd7YFKZBoJmFqMBYzKKYq";

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

export async function verifyPassword(
  plain: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/** Burn equivalent CPU time when the user doesn't exist. */
export async function fakeVerify(plain: string): Promise<void> {
  await bcrypt.compare(plain, DUMMY_HASH);
}

/** Minimum viable policy — staff, not the public. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Password must be at least 8 characters";
  if (password.length > 100) return "Password is too long";
  return null;
}

export function generateInitialPassword(
  fullName: string,
  msisdn: string
): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter((part) => /[a-z]/i.test(part));

  // Prefer the surname; fall back to the only name we have
  const surname = parts.length > 1 ? parts[parts.length - 1] : parts[0] ?? "";
  const letters = surname.replace(/[^a-z]/gi, "");

  const stem = letters
    ? letters.charAt(0).toUpperCase() + letters.slice(1, 4).toLowerCase()
    : "Staff";

  const digits = msisdn.replace(/\D/g, "");
  // Short names would otherwise fall under the 8-character minimum
  const digitCount = Math.max(4, 8 - stem.length);

  return `${stem}${digits.slice(-digitCount)}`;
}