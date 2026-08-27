// components/staff/job-card.tsx

"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatKES, formatPhone, elapsed } from "@/lib/format";
import {
  ServicePicker,
  useSelectionHandlers,
} from "@/components/staff/service-picker";
import type { Job, OfferOption, ServiceOption } from "@/lib/types";

/**
 * One car, one card. Sized for a tablet used with damp hands:
 * generous touch targets, no hover-only affordances, and the plate
 * rendered as a plate so it reads at arm's length.
 */

type Props = {
  job: Job;
  services: ServiceOption[];
  offers: OfferOption[];
  isAdmin: boolean;
  onChanged: () => void;
};

type Panel = "none" | "add" | "cash" | "writeoff";

export function JobCard({ job, services, offers, isAdmin, onChanged }: Props) {
  const [panel, setPanel] = useState<Panel>("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pickedServices, setPickedServices] = useState<string[]>([]);
  const [pickedOffers, setPickedOffers] = useState<string[]>([]);
  const [cashAmount, setCashAmount] = useState("");
  const [reason, setReason] = useState("");
  const [phone, setPhone] = useState(job.customerPhone ?? "");

  const { toggleService, toggleOffer } = useSelectionHandlers({
    offers,
    setSelectedServices: setPickedServices,
    setSelectedOffers: setPickedOffers,
  });

  const balance = Number(job.balance);
  const inService = job.status === "IN_SERVICE";
  const nothingPicked =
    pickedServices.length === 0 && pickedOffers.length === 0;

  const addTotal =
    services
      .filter((service) => pickedServices.includes(service.id))
      .reduce((sum, service) => sum + Number(service.price), 0) +
    offers
      .filter((offer) => pickedOffers.includes(offer.id))
      .reduce((sum, offer) => sum + Number(offer.price), 0);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      setPanel("none");
      setPickedServices([]);
      setPickedOffers([]);
      setCashAmount("");
      setReason("");
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  const endWash = () =>
    run(() =>
      api.patch(`/api/jobs/${job.id}`, {
        action: "END_SERVICE",
        ...(phone ? { phone } : {}),
      })
    );

  const addItems = () =>
    run(() =>
      api.post(`/api/jobs/${job.id}/items`, {
        serviceIds: pickedServices,
        offerIds: pickedOffers,
      })
    );

  const recordCash = () =>
    run(() =>
      api.post("/api/payments/cash", {
        jobId: job.id,
        ...(cashAmount ? { amount: Number(cashAmount) } : {}),
      })
    );

  const sendPrompt = () =>
    run(() =>
      api.post("/api/payments/stk", {
        plate: job.plateNumber,
        phone,
        jobId: job.id,
      })
    );

  const writeOff = () =>
    run(() =>
      api.patch(`/api/jobs/${job.id}`, { action: "WRITE_OFF", reason })
    );

  const cancel = () => {
    if (!confirm(`Cancel job ${job.jobNumber}? No work will be billed.`)) return;
    run(() => api.patch(`/api/jobs/${job.id}`, { action: "CANCEL" }));
  };

  return (
    <article className="rounded-2xl border border-steel/30 bg-white p-4 shadow-sm">
      {/* Head */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="plate plate-sm">{job.plateNumber}</span>
          <div className="text-xs leading-tight text-deep/60">
            <span className="block font-mono">{job.jobNumber}</span>
            <span className="block">
              {inService ? "In bay" : "Washed"} · {elapsed(job.createdAt)}
            </span>
          </div>
        </div>

        <div className="text-right">
          <p className="text-lg font-bold">{formatKES(job.balance)}</p>
          {Number(job.paid) > 0 && (
            <p className="text-xs text-deep/60">
              {formatKES(job.paid)} paid of {formatKES(job.total)}
            </p>
          )}
        </div>
      </div>

      {/* Flags that need a human to notice */}
      {(job.initiatedBy === "CUSTOMER" || job.hasStaffAdditions) && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {job.initiatedBy === "CUSTOMER" && (
            <span className="rounded-full bg-plate/40 px-2 py-1 font-semibold">
              Self-declared — check the car
            </span>
          )}
          {job.hasStaffAdditions && (
            <span className="rounded-full bg-rinse/20 px-2 py-1 font-semibold">
              Corrected by staff
            </span>
          )}
        </div>
      )}

      {/* Items */}
      <ul className="mt-3 space-y-1 text-sm">
        {job.items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span className={item.addedByStaff ? "" : "text-deep/70"}>
              {item.name}
            </span>
            <span className="shrink-0 tabular-nums">
              {formatKES(item.price)}
            </span>
          </li>
        ))}
      </ul>

      {job.staffNote && (
        <p className="mt-3 rounded-lg bg-foam px-3 py-2 text-xs text-deep/70">
          {job.staffNote}
        </p>
      )}

      {error && <p className="mt-3 text-sm font-medium text-red-700">{error}</p>}

      {/* Actions */}
      <div className="mt-4 flex flex-wrap gap-2">
        <Action onClick={() => setPanel(panel === "add" ? "none" : "add")}>
          Add service
        </Action>

        {inService ? (
          <Action primary onClick={endWash} disabled={busy}>
            Wash done
          </Action>
        ) : (
          <>
            <Action
              primary
              onClick={() => setPanel(panel === "cash" ? "none" : "cash")}
            >
              Take cash
            </Action>
            <Action onClick={sendPrompt} disabled={busy || !phone}>
              Send M-Pesa prompt
            </Action>
          </>
        )}

        {inService && (
          <Action onClick={cancel} disabled={busy}>
            Cancel
          </Action>
        )}

        {!inService && isAdmin && balance > 0 && (
          <Action
            onClick={() => setPanel(panel === "writeoff" ? "none" : "writeoff")}
          >
            Write off
          </Action>
        )}
      </div>

      {/* ── Add services ──────────────────────────────── */}
      {panel === "add" && (
        <PanelBox>
          <p className="mb-3 text-sm font-semibold">
            What else was done to this car?
          </p>

          <ServicePicker
            services={services}
            offers={offers}
            selectedServices={pickedServices}
            selectedOffers={pickedOffers}
            onToggleService={toggleService}
            onToggleOffer={toggleOffer}
            columns={1}
          />

          <button
            className="btn btn-primary mt-3 w-full"
            onClick={addItems}
            disabled={busy || nothingPicked}
          >
            {nothingPicked
              ? "Add to bill"
              : `Add ${formatKES(addTotal)} to bill`}
          </button>
        </PanelBox>
      )}

      {/* ── Cash ──────────────────────────────────────── */}
      {panel === "cash" && (
        <PanelBox>
          <p className="mb-2 text-sm font-semibold">
            Cash received — recorded against your name
          </p>

          <input
            type="number"
            inputMode="decimal"
            value={cashAmount}
            onChange={(event) => setCashAmount(event.target.value)}
            placeholder={`Full balance (${formatKES(job.balance)})`}
            className="input"
          />
          <p className="mt-1 text-xs text-deep/60">
            Leave blank to settle the full balance. Part payments are
            allowed; overpayment is not — give change instead.
          </p>

          <button
            className="btn btn-primary mt-3 w-full"
            onClick={recordCash}
            disabled={busy}
          >
            Record cash
          </button>
        </PanelBox>
      )}

      {/* ── Write off ─────────────────────────────────── */}
      {panel === "writeoff" && (
        <PanelBox>
          <p className="mb-2 text-sm font-semibold">
            Write off {formatKES(job.balance)}?
          </p>
          <p className="mb-2 text-xs text-deep/60">
            The wash happened and the money didn&apos;t. This is recorded
            as a loss against your name and shows in reports.
          </p>

          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Reason — e.g. drove off before paying"
            className="input"
          />

          <button
            className="btn btn-primary mt-3 w-full"
            onClick={writeOff}
            disabled={busy || !reason.trim()}
          >
            Confirm write-off
          </button>
        </PanelBox>
      )}

      {/* Phone capture — needed before an M-Pesa prompt can be sent */}
      {!inService && !job.customerPhone && (
        <div className="mt-3">
          <label className="mb-1 block text-xs font-semibold text-deep/70">
            Customer phone (for the M-Pesa prompt)
          </label>
          <input
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="0712 345 678"
            className="input"
          />
        </div>
      )}

      {job.customerPhone && (
        <p className="mt-3 text-xs text-deep/50">
          {formatPhone(job.customerPhone)}
        </p>
      )}
    </article>
  );
}

function Action({
  children,
  onClick,
  disabled,
  primary,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition disabled:opacity-40 ${
        primary
          ? "bg-rinse text-white"
          : "border-2 border-deep/20 text-deep hover:bg-foam"
      }`}
    >
      {children}
    </button>
  );
}

function PanelBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-4 rounded-xl border border-steel/30 bg-foam p-3">
      {children}
    </div>
  );
}