/** Money + phone helpers. Prisma returns Decimal; never let it reach JSX raw. */

type Money = number | string | { toString(): string };

export function toNumber(value: Money): number {
  return typeof value === "number" ? value : Number(value.toString());
}

/** 1200 -> "KES 1,200" */
export function formatKES(value: Money): string {
  return `KES ${toNumber(value).toLocaleString("en-KE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Daraja requires 2547XXXXXXXX. Accepts every way a Kenyan
 * writes their number and returns the one format M-Pesa accepts.
 */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");

  if (/^254[71]\d{8}$/.test(digits)) return digits;
  if (/^0[71]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[71]\d{8}$/.test(digits)) return `254${digits}`;

  return null;
}

/** "254712345678" -> "0712 345 678" — display only */
export function formatPhone(msisdn: string): string {
  if (!/^254\d{9}$/.test(msisdn)) return msisdn;
  const local = `0${msisdn.slice(3)}`;
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}

export function phoneError(input: string): string | null {
  if (!input.trim()) return "Enter the phone number";
  if (!normalizePhone(input)) return "Use a Safaricom number, e.g. 0712 345 678";
  return null;
}

export function formatTime(date: Date | string): string {
  return new Date(date).toLocaleTimeString("en-KE", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "23m" / "1h 40m" — how long a car has been in the bay */
export function elapsed(since: Date | string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}