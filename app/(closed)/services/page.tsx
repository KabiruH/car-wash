// app/(closed)/services/page.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatKES } from "@/lib/format";

/**
 * The rate card.
 *
 * Services are a table with inline editing — they're dense,
 * comparable, and the usual action is nudging one price. Offers get
 * a builder instead, because a percentage needs a live preview
 * before anyone commits to it.
 *
 * Editing a price here is safe for history: job_items store
 * priceAtPurchase, so past jobs and receipts keep the figure the
 * customer actually agreed to.
 */

type Service = {
  id: string;
  name: string;
  description: string | null;
  price: string;
  vehicleCategory: string | null;
  isActive: boolean;
  sortOrder: number;
};

type Offer = {
  id: string;
  name: string;
  description: string | null;
  price: string;
  discountPercent: string | null;
  basisService: { id: string; name: string; price: string } | null;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
};

const CATEGORIES = [
  "",
  "SALOON",
  "SUV",
  "PICKUP",
  "LORRY",
  "MOTORCYCLE",
  "OTHER",
];

export default function ServicesPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [serviceData, offerData] = await Promise.all([
        api.get<{ services: Service[] }>("/api/services?includeInactive=true"),
        api.get<{ offers: Offer[] }>("/api/offers?scope=all"),
      ]);
      setServices(serviceData.services);
      setOffers(offerData.offers);
      setError(null);
    } catch {
      setError("Couldn't load the rate card.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return <p className="py-16 text-center text-deep/50">Loading…</p>;
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-10 px-4 py-6">
      <header>
        <h1 className="text-2xl">Services &amp; offers</h1>
        <p className="text-sm text-deep/60">
          What you charge. Changing a price here never alters a job
          that&apos;s already been billed.
        </p>
      </header>

      {error && <p className="text-sm font-medium text-red-700">{error}</p>}

      <ServicesTable services={services} onChanged={load} />
      <OffersSection offers={offers} services={services} onChanged={load} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Services
// ─────────────────────────────────────────────────────────

function ServicesTable({
  services,
  onChanged,
}: {
  services: Service[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Services</h2>
        {!adding && (
          <button
            className="btn btn-primary min-h-11 px-4 text-sm"
            onClick={() => setAdding(true)}
          >
            Add service
          </button>
        )}
      </div>

      {adding && (
        <ServiceForm
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}

      <div className="mt-3 overflow-hidden rounded-xl border border-steel/30 bg-white">
        {/* Header row only on wider screens — on a narrow tablet the
            cards carry their own labels */}
        <div className="hidden border-b border-steel/25 bg-foam px-4 py-2 text-xs font-semibold uppercase tracking-wider text-deep/60 sm:grid sm:grid-cols-[1fr_7rem_6rem_5rem]">
          <span>Service</span>
          <span className="text-right">Price</span>
          <span className="text-center">Status</span>
          <span />
        </div>

        <ul className="divide-y divide-steel/25">
          {services.map((service) =>
            editing === service.id ? (
              <li key={service.id} className="p-3">
                <ServiceForm
                  service={service}
                  onCancel={() => setEditing(null)}
                  onSaved={() => {
                    setEditing(null);
                    onChanged();
                  }}
                />
              </li>
            ) : (
              <li
                key={service.id}
                className={`grid grid-cols-[1fr_auto] items-center gap-3 p-3 sm:grid-cols-[1fr_7rem_6rem_5rem] sm:px-4 ${
                  service.isActive ? "" : "opacity-55"
                }`}
              >
                <div className="min-w-0">
                  <p className="font-semibold">{service.name}</p>
                  {service.description && (
                    <p className="truncate text-sm text-deep/60">
                      {service.description}
                    </p>
                  )}
                  {service.vehicleCategory && (
                    <span className="mt-1 inline-block rounded-full bg-foam px-2 py-0.5 text-xs">
                      {service.vehicleCategory}
                    </span>
                  )}
                </div>

                <p className="text-right font-bold tabular-nums">
                  {formatKES(service.price)}
                </p>

                <p className="hidden text-center text-xs sm:block">
                  {service.isActive ? (
                    <span className="rounded-full bg-rinse/20 px-2 py-1 font-semibold">
                      Active
                    </span>
                  ) : (
                    <span className="rounded-full bg-steel/25 px-2 py-1 font-semibold">
                      Hidden
                    </span>
                  )}
                </p>

                <div className="col-span-2 sm:col-span-1 sm:text-right">
                  <button
                    onClick={() => setEditing(service.id)}
                    className="min-h-11 rounded-lg border-2 border-deep/20 px-4 text-sm font-semibold text-deep"
                  >
                    Edit
                  </button>
                </div>
              </li>
            )
          )}
        </ul>

        {services.length === 0 && (
          <p className="p-8 text-center text-sm text-deep/60">
            No services yet. Add the first one.
          </p>
        )}
      </div>
    </section>
  );
}

function ServiceForm({
  service,
  onCancel,
  onSaved,
}: {
  service?: Service;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(service?.name ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [price, setPrice] = useState(service?.price ?? "");
  const [category, setCategory] = useState(service?.vehicleCategory ?? "");
  const [isActive, setIsActive] = useState(service?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    setBusy(true);

    const payload = {
      name,
      description: description || null,
      price: Number(price),
      vehicleCategory: category || null,
      ...(service ? { isActive } : {}),
    };

    try {
      if (service) {
        await api.patch(`/api/services/${service.id}`, payload);
      } else {
        await api.post("/api/services", payload);
      }
      onSaved();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border-2 border-rinse bg-white p-3 sm:p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Name
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Full wash"
            className="input"
            autoFocus
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Price (KES)
          </span>
          <input
            type="number"
            inputMode="decimal"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder="800"
            className="input"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Vehicle type
          </span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="input"
          >
            {CATEGORIES.map((option) => (
              <option key={option} value={option}>
                {option || "Any"}
              </option>
            ))}
          </select>
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Description
          </span>
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Exterior, interior wipe-down, tyres"
            className="input"
          />
        </label>
      </div>

      {service && (
        <label className="mt-3 flex items-center gap-3">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
            className="h-5 w-5"
          />
          <span className="text-sm">
            Show on the customer&apos;s payment page
          </span>
        </label>
      )}

      {error && <p className="mt-3 text-sm font-medium text-red-700">{error}</p>}

      <div className="mt-4 flex gap-2">
        <button
          className="btn btn-primary min-h-12 flex-1 sm:flex-none"
          onClick={save}
          disabled={busy || !name.trim() || !price}
        >
          {busy ? "Saving…" : service ? "Save changes" : "Add service"}
        </button>
        <button onClick={onCancel} className="btn-outline">
          Cancel
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Offers
// ─────────────────────────────────────────────────────────

function OffersSection({
  offers,
  services,
  onChanged,
}: {
  offers: Offer[];
  services: Service[];
  onChanged: () => void;
}) {
  const [building, setBuilding] = useState(false);

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Offers</h2>
          <p className="text-sm text-deep/60">
            Promotional prices customers can pick instead of a service.
          </p>
        </div>
        {!building && (
          <button
            className="btn btn-primary min-h-11 !px-4 text-sm"
            onClick={() => setBuilding(true)}
          >
            New offer
          </button>
        )}
      </div>

      {building && (
        <OfferBuilder
          services={services.filter((service) => service.isActive)}
          onCancel={() => setBuilding(false)}
          onSaved={() => {
            setBuilding(false);
            onChanged();
          }}
        />
      )}

      <ul className="mt-3 divide-y divide-steel/25 overflow-hidden rounded-xl border border-steel/30 bg-white">
        {offers.map((offer) => (
          <li
            key={offer.id}
            className={`grid grid-cols-[1fr_auto] items-start gap-3 p-3 sm:px-4 ${
              offer.isActive ? "" : "opacity-55"
            }`}
          >
            <div className="min-w-0">
              <p className="font-semibold">{offer.name}</p>

              {offer.basisService && offer.discountPercent && (
                <p className="text-sm text-deep/70">
                  {Number(offer.discountPercent)}% off {offer.basisService.name}
                  <span className="ml-2 text-deep/50 line-through">
                    {formatKES(offer.basisService.price)}
                  </span>
                </p>
              )}

              {!offer.basisService && offer.description && (
                <p className="truncate text-sm text-deep/60">
                  {offer.description}
                </p>
              )}

              {(offer.startsAt || offer.endsAt) && (
                <p className="mt-1 text-xs text-deep/50">
                  {offer.startsAt
                    ? new Date(offer.startsAt).toLocaleDateString("en-GB")
                    : "Now"}
                  {" – "}
                  {offer.endsAt
                    ? new Date(offer.endsAt).toLocaleDateString("en-GB")
                    : "no end date"}
                </p>
              )}
            </div>

            <div className="text-right">
              <p className="font-bold tabular-nums">{formatKES(offer.price)}</p>
              <ToggleOffer offer={offer} onChanged={onChanged} />
            </div>
          </li>
        ))}

        {offers.length === 0 && !building && (
          <li className="p-8 text-center text-sm text-deep/60">
            No offers running.
          </li>
        )}
      </ul>
    </section>
  );
}

function ToggleOffer({
  offer,
  onChanged,
}: {
  offer: Offer;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    try {
      await api.patch(`/api/offers/${offer.id}`, { isActive: !offer.isActive });
      onChanged();
    } catch {
      // Surfaced by the list refusing to change
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={toggle}
      disabled={busy}
      className="py-1 text-xs font-semibold text-deep/60 underline"
    >
      {offer.isActive ? "Deactivate" : "Reactivate"}
    </button>
  );
}

function OfferBuilder({
  services,
  onCancel,
  onSaved,
}: {
  services: Service[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [basisId, setBasisId] = useState("");
  const [percent, setPercent] = useState("");
  const [name, setName] = useState("");
  const [override, setOverride] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const basis = services.find((service) => service.id === basisId);
  const basePrice = basis ? Number(basis.price) : 0;
  const percentValue = Number(percent);

  const validPercent =
    Number.isFinite(percentValue) && percentValue > 0 && percentValue < 100;

  // Mirrors the server's rounding exactly — a preview that disagrees
  // with the saved figure is worse than no preview
  const computed = validPercent
    ? Math.round(basePrice * (1 - percentValue / 100))
    : null;

  const finalPrice = override ? Number(override) : computed;
  const saving = computed !== null ? basePrice - (finalPrice ?? 0) : 0;

  async function save() {
    setError(null);
    setBusy(true);

    try {
      await api.post("/api/offers", {
        name: name.trim(),
        basisServiceId: basisId,
        discountPercent: percentValue,
        price: override ? Number(override) : undefined,
        startsAt: startsAt || null,
        endsAt: endsAt || null,
      });
      onSaved();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border-2 border-rinse bg-white p-3 sm:p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Based on
          </span>
          <select
            value={basisId}
            onChange={(event) => {
              setBasisId(event.target.value);
              const chosen = services.find(
                (service) => service.id === event.target.value
              );
              // Suggest a name so the admin usually just types nothing
              if (chosen && percent) {
                setName(`${chosen.name} — ${percent}% off`);
              }
            }}
            className="input"
          >
            <option value="">Choose a service</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} — {formatKES(service.price)}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Discount (%)
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            value={percent}
            onChange={(event) => {
              setPercent(event.target.value);
              if (basis && event.target.value) {
                setName(`${basis.name} — ${event.target.value}% off`);
              }
            }}
            placeholder="20"
            className="input"
          />
        </label>
      </div>

      {/* Live preview — the point of the whole builder */}
      {basis && (
        <div className="mt-4 rounded-xl bg-ink p-4 text-foam">
          {validPercent ? (
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wider text-steel">
                  Customer pays
                </p>
                <p className="font-display text-3xl font-extrabold">
                  {formatKES(finalPrice ?? 0)}
                </p>
              </div>
              <div className="text-right text-sm text-steel">
                <p className="line-through">{formatKES(basePrice)}</p>
                <p className="font-semibold text-rinse">
                  saves {formatKES(saving)}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-steel">
              Enter a discount between 1 and 99 to see the price.
            </p>
          )}
        </div>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Offer name
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Full wash — 20% off"
            className="input"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Round price to{" "}
            <span className="font-normal normal-case">(optional)</span>
          </span>
          <input
            type="number"
            inputMode="decimal"
            value={override}
            onChange={(event) => setOverride(event.target.value)}
            placeholder={computed ? String(computed) : "Leave blank"}
            className="input"
          />
          <span className="mt-1 block text-xs text-deep/50">
            A tidy number like 600 sells better than 639.
          </span>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Starts
          </span>
          <input
            type="date"
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
            className="input"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
            Ends
          </span>
          <input
            type="date"
            value={endsAt}
            onChange={(event) => setEndsAt(event.target.value)}
            className="input"
          />
        </label>
      </div>

      <p className="mt-2 text-xs text-deep/50">
        Leave the dates blank to run it until you turn it off.
      </p>

      {error && <p className="mt-3 text-sm font-medium text-red-700">{error}</p>}

      <div className="mt-4 flex gap-2">
        <button
          className="btn btn-primary !min-h-12 flex-1 sm:flex-none"
          onClick={save}
          disabled={busy || !basisId || !validPercent || !name.trim()}
        >
          {busy ? "Saving…" : "Create offer"}
        </button>
        <button onClick={onCancel} className="btn-outline">
          Cancel
        </button>
      </div>
    </div>
  );
}