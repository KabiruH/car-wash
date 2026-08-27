// components/staff/new-job-form.tsx

"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { normalizePlate, plateError } from "@/lib/plate";
import { formatKES, formatPhone } from "@/lib/format";
import {
  ServicePicker,
  useSelectionHandlers,
} from "@/components/staff/service-picker";
import type { OfferOption, ServiceOption } from "@/lib/types";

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
  offers,
  onCreated,
  onCancel,
}: {
  services: ServiceOption[];
  offers: OfferOption[];
  onCreated: () => void;
  onCancel: () => void;
}) {
  const [plate, setPlate] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [selectedOffers, setSelectedOffers] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { toggleService, toggleOffer } = useSelectionHandlers({
    offers,
    setSelectedServices,
    setSelectedOffers,
  });

  const total =
    services
      .filter((service) => selectedServices.includes(service.id))
      .reduce((sum, service) => sum + Number(service.price), 0) +
    offers
      .filter((offer) => selectedOffers.includes(offer.id))
      .reduce((sum, offer) => sum + Number(offer.price), 0);

  const nothingPicked =
    selectedServices.length === 0 && selectedOffers.length === 0;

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

    if (nothingPicked) {
      return setError("Choose at least one service");
    }

    setError(null);
    setBusy(true);

    try {
      await api.post("/api/jobs", {
        plate: normalizePlate(plate),
        phone: phone || null,
        serviceIds: selectedServices,
        offerIds: selectedOffers,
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

      {/* What the car is getting */}
      <div className="mt-5">
        <ServicePicker
          services={services}
          offers={offers}
          selectedServices={selectedServices}
          selectedOffers={selectedOffers}
          onToggleService={toggleService}
          onToggleOffer={toggleOffer}
        />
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
            className="input"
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
            className="input"
          />
        </div>
      </div>

      {error && <p className="mt-4 text-sm font-medium text-red-700">{error}</p>}

      <div className="mt-5 flex items-center justify-between gap-4">
        <p className="text-lg font-bold">{formatKES(total)}</p>
        <button
          className="btn btn-primary"
          onClick={create}
          disabled={busy || nothingPicked}
        >
          {busy ? "Starting…" : "Start wash"}
        </button>
      </div>
    </section>
  );
}