// components/staff/service-picker.tsx

"use client";

import { formatKES } from "@/lib/format";
import type { OfferOption, ServiceOption } from "@/lib/types";

/**
 * The one place staff choose what a car is getting — used when
 * logging a car in and when adding work mid-wash.
 *
 * Offers sit on top and a service an offer covers is locked out.
 * An attendant who taps the full-price version of something we're
 * actively discounting has overcharged the customer, and they'll
 * find out at the payment screen when the figure doesn't match the
 * sign at the gate.
 */

export function offerMap(offers: OfferOption[]) {
  return new Map(
    offers
      .filter((offer) => offer.basisServiceId)
      .map((offer) => [offer.basisServiceId!, offer])
  );
}

export function ServicePicker({
  services,
  offers,
  selectedServices,
  selectedOffers,
  onToggleService,
  onToggleOffer,
  columns = 2,
}: {
  services: ServiceOption[];
  offers: OfferOption[];
  selectedServices: string[];
  selectedOffers: string[];
  onToggleService: (id: string) => void;
  onToggleOffer: (offer: OfferOption) => void;
  columns?: 1 | 2;
}) {
  const covered = offerMap(offers);
  const grid = columns === 2 ? "sm:grid-cols-2" : "";

  return (
    <div className="space-y-4">
      {offers.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-deep/60">
            On offer
          </p>

          <div className={`grid gap-2 ${grid}`}>
            {offers.map((offer) => {
              const isOn = selectedOffers.includes(offer.id);
              const was = offer.basisService
                ? Number(offer.basisService.price)
                : null;

              return (
                <button
                  key={offer.id}
                  type="button"
                  aria-pressed={isOn}
                  onClick={() => onToggleOffer(offer)}
                  className={`flex min-h-14 items-center justify-between gap-2 rounded-lg border-2 px-3 py-2 text-left text-sm ${
                    isOn ? "border-plate bg-plate/25" : "border-plate/50"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {offer.name}
                    </span>
                    {offer.discountPercent && (
                      <span className="block text-xs text-deep/60">
                        {Number(offer.discountPercent)}% off
                      </span>
                    )}
                  </span>

                  <span className="shrink-0 text-right">
                    {was !== null && (
                      <span className="block text-xs text-deep/50 line-through">
                        {formatKES(was)}
                      </span>
                    )}
                    <span className="block font-bold">
                      {formatKES(offer.price)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        {offers.length > 0 && (
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-deep/60">
            Services
          </p>
        )}

        <div className={`grid gap-2 ${grid}`}>
          {services.map((service) => {
            const isOn = selectedServices.includes(service.id);
            const offer = covered.get(service.id);

            return (
              <button
                key={service.id}
                type="button"
                aria-pressed={isOn}
                disabled={Boolean(offer)}
                onClick={() => onToggleService(service.id)}
                className={`flex min-h-14 items-center justify-between gap-2 rounded-lg border-2 px-3 py-2 text-left text-sm ${
                  isOn ? "border-rinse bg-rinse/10" : "border-steel/30"
                } ${offer ? "opacity-45" : ""}`}
              >
                <span className="min-w-0">
                  <span className="block truncate">{service.name}</span>
                  {offer && (
                    <span className="block text-xs font-semibold text-deep">
                      Use the offer above
                    </span>
                  )}
                </span>

                <span
                  className={`shrink-0 font-semibold ${
                    offer ? "line-through" : ""
                  }`}
                >
                  {formatKES(service.price)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Selecting an offer clears the service it discounts, and vice
 * versa. Without this a car gets billed for the same wash twice.
 */
export function useSelectionHandlers({
  offers,
  setSelectedServices,
  setSelectedOffers,
}: {
  offers: OfferOption[];
  setSelectedServices: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedOffers: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  const covered = offerMap(offers);

  function toggleOffer(offer: OfferOption) {
    setSelectedOffers((previous) =>
      previous.includes(offer.id)
        ? previous.filter((id) => id !== offer.id)
        : [...previous, offer.id]
    );

    if (offer.basisServiceId) {
      setSelectedServices((previous) =>
        previous.filter((id) => id !== offer.basisServiceId)
      );
    }
  }

  function toggleService(serviceId: string) {
    if (covered.has(serviceId)) return;

    setSelectedServices((previous) =>
      previous.includes(serviceId)
        ? previous.filter((id) => id !== serviceId)
        : [...previous, serviceId]
    );
  }

  return { toggleService, toggleOffer };
}