// components/staff/new-job-form.tsx

"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { normalizePlate, plateError } from "@/lib/plate";
import { formatKES, formatPhone } from "@/lib/format";
import type { ServiceOption } from "@/lib/types";

/**
 * Logging a car in. The attendant does this as the car rolls in, so
 * the only required field is the plate — phone can wait until payment.
 *
 * Plate entry autocompletes against vehicles we've seen before, which
 * turns a returning regular into one tap instead of ten characters on
 * a wet tablet, and pulls their last phone number along with it.
 */

type Suggestion = {
  plateNumber: string;
  lastPhone: string | null;
  visits: number;
};

export function NewJobForm({
  services,
  onCreated,
  onCancel,
}: {
  services: ServiceOption[];
  onCreated: () => void;
  onCancel: () => void;
}) {
  const [plate, setPlate] = useState("");
  const [phone, setPhone] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = services
    .filter((service) => picked.includes(service.id))
    .reduce((sum, service) => sum + Number(service.price), 0);

  // ── Plate autocomplete ────────────────────────────────
  useEffect(() => {
    const query = normalizePlate(plate);

    if (query.length < 3) {
      setSuggestions([]);
      return;
    }

    // Debounced: the attendant is typing, not searching
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<{ vehicles: Suggestion[] }>(
          `/api/vehicles?q=${encodeURIComponent(query)}`
        );
        setSuggestions(data.vehicles);
      } catch {
        setSuggestions([]);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [plate]);

  async function create() {
    const problem = plateError(plate);
    if (problem) return setError(problem);

    if (picked.length === 0) {
      return setError("Choose at least one service");
    }

    setError(null);
    setBusy(true);

    try {
      await api.post("/api/jobs", {
        plate: normalizePlate(plate),
        phone: phone || null,
        serviceIds: picked,
        note: note || undefined,
      });
      onCreated();
    } catch (caught) {
      // 409 means this car already has an open job — the duplicate
      // guard doing its job, not a mistake worth hiding
      setError(
        caught instanceof ApiError ? caught.message : "Couldn't create the job"
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border-2 border-rinse bg-white p-4 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-bold">Log a car in</h2>
        <button
          onClick={onCancel}
          className="rounded-lg px-3 py-2 text-sm text-deep/60 hover:bg-foam"
        >
          Close
        </button>
      </div>

      {/* Plate */}
      <label htmlFor="new-plate" className="mb-2 block text-sm font-semibold">
        Number plate
      </label>
      <input
        id="new-plate"
        value={plate}
        onChange={(event) => setPlate(event.target.value)}
        placeholder="KDA 123A"
        autoCapitalize="characters"
        autoComplete="off"
        className="plate-input"
      />

      {suggestions.length > 0 && (
        <ul className="mt-2 divide-y divide-steel/20 overflow-hidden rounded-lg border border-steel/30">
          {suggestions.map((vehicle) => (
            <li key={vehicle.plateNumber}>
              <button
                type="button"
                onClick={() => {
                  setPlate(vehicle.plateNumber);
                  if (vehicle.lastPhone) setPhone(vehicle.lastPhone);
                  setSuggestions([]);
                }}
                className="flex w-full items-center justify-between px-3 py-3 text-left text-sm hover:bg-foam"
              >
                <span className="font-semibold">{vehicle.plateNumber}</span>
                <span className="text-xs text-deep/60">
                  {vehicle.visits} visit{vehicle.visits === 1 ? "" : "s"}
                  {vehicle.lastPhone
                    ? ` · ${formatPhone(vehicle.lastPhone)}`
                    : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Services */}
      <p className="mb-2 mt-5 text-sm font-semibold">Services</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {services.map((service) => {
          const on = picked.includes(service.id);
          return (
            <button
              key={service.id}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setPicked((prev) =>
                  on
                    ? prev.filter((id) => id !== service.id)
                    : [...prev, service.id]
                )
              }
              className={`flex min-h-14 items-center justify-between gap-2 rounded-lg border-2 px-3 py-2 text-left text-sm ${
                on ? "border-rinse bg-rinse/10" : "border-steel/30"
              }`}
            >
              <span>{service.name}</span>
              <span className="shrink-0 font-semibold">
                {formatKES(service.price)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Optional extras */}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="new-phone"
            className="mb-2 block text-sm font-semibold"
          >
            Phone <span className="font-normal text-deep/50">(optional)</span>
          </label>
          <input
            id="new-phone"
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="0712 345 678"
            className="w-full rounded-lg border-2 border-steel/30 px-3 py-3"
          />
        </div>

        <div>
          <label htmlFor="new-note" className="mb-2 block text-sm font-semibold">
            Note <span className="font-normal text-deep/50">(optional)</span>
          </label>
          <input
            id="new-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="e.g. scratch on left door"
            className="w-full rounded-lg border-2 border-steel/30 px-3 py-3"
          />
        </div>
      </div>

      {error && <p className="mt-4 text-sm font-medium text-red-700">{error}</p>}

      <div className="mt-5 flex items-center justify-between gap-4">
        <p className="text-lg font-bold">{formatKES(total)}</p>
        <button
          className="btn btn-primary"
          onClick={create}
          disabled={busy || picked.length === 0}
        >
          {busy ? "Starting…" : "Start wash"}
        </button>
      </div>
    </section>
  );
}