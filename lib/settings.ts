// lib/settings.ts

import { prisma } from "@/lib/prisma";

/**
 * Runtime config the owner can change without a deploy.
 * Read on nearly every request, changed a few times a year —
 * so cache it, with a short TTL so an admin edit lands promptly.
 */

const TTL_MS = 60_000;

let cache: Map<string, string> | null = null;
let cachedAt = 0;

async function load(): Promise<Map<string, string>> {
  if (cache && Date.now() - cachedAt < TTL_MS) return cache;

  const rows = await prisma.setting.findMany({
    select: { key: true, value: true },
  });

  cache = new Map(rows.map((row) => [row.key, row.value]));
  cachedAt = Date.now();
  return cache;
}

export async function getSetting(
  key: string,
  fallback: string
): Promise<string> {
  const settings = await load();
  return settings.get(key) ?? fallback;
}

export async function getNumberSetting(
  key: string,
  fallback: number
): Promise<number> {
  const raw = await getSetting(key, String(fallback));
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await prisma.setting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
  invalidateSettings();
}

export function invalidateSettings(): void {
  cache = null;
  cachedAt = 0;
}

/** How long a job stays "open" for plate lookup. Default 6 hours. */
export async function getOpenJobWindowMs(): Promise<number> {
  const hours = await getNumberSetting("open_job_window_hours", 6);
  return hours * 60 * 60 * 1000;
}