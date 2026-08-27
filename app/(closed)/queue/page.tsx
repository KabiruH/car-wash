// app/queue/page.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatKES } from "@/lib/format";
import { JobCard } from "@/components/staff/job-card";
import { NewJobForm } from "@/components/staff/new-job-form";
import type { Job, OfferOption, ServiceOption, SessionUser } from "@/lib/types";
/**
 * The screen the business runs on.
 *
 * Two sections, because they need different things from the person
 * looking at them: cars in the bay need work finished, cars awaiting
 * payment need money collected — and the second group is where
 * revenue leaks, so it sits on top.
 *
 * Polls every 10 seconds. A customer paying by QR changes this screen
 * without anyone touching it, and an attendant staring at a stale
 * balance will chase money that's already arrived.
 */

const REFRESH_MS = 30_000;

export default function StaffQueuePage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offers, setOffers] = useState<OfferOption[]>([]);

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ jobs: Job[] }>("/api/jobs?status=open");
      setJobs(data.jobs);
      setError(null);
    } catch {
      setError("Lost connection. Retrying…");
    } finally {
      setLoading(false);
    }
  }, []);

  // One-time: services and identity don't change minute to minute
  useEffect(() => {
    (async () => {
      try {
          const [serviceData, offerData, me] = await Promise.all([
          api.get<{ services: ServiceOption[] }>("/api/services"),
          api.get<{ offers: OfferOption[] }>("/api/offers?scope=live"),
          api.get<SessionUser>("/api/auth/me"),
        ]);
        setServices(serviceData.services);
        setOffers(offerData.offers);
        setUser(me);

      } catch {
        // Layout already guarantees a session; a failure here is
        // transient and the next poll will not depend on it
      }
    })();
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const inService = jobs.filter((job) => job.status === "IN_SERVICE");
  const awaiting = jobs.filter((job) => job.status === "AWAITING_PAYMENT");

  const outstanding = awaiting.reduce(
    (sum, job) => sum + Number(job.balance),
    0
  );

  return (
    <div className="space-y-6">
      {/* Head */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl">Queue</h1>
          <p className="text-sm text-deep/60">
            {inService.length} in the bay · {awaiting.length} awaiting payment
            {outstanding > 0 && ` · ${formatKES(outstanding)} outstanding`}
          </p>
        </div>

        {!showNew && (
          <button className="btn btn-primary" onClick={() => setShowNew(true)}>
            Log a car in
          </button>
        )}
      </div>

      {error && (
        <p className="rounded-lg bg-plate/30 px-4 py-3 text-sm font-medium">
          {error}
        </p>
      )}

      {showNew && (
        <NewJobForm
          services={services}
          offers={offers}
          onCancel={() => setShowNew(false)}
          onCreated={() => {
            setShowNew(false);
            load();
          }}
        />
      )}

      {loading && jobs.length === 0 && (
        <p className="py-12 text-center text-deep/50">Loading…</p>
      )}

      {/* Awaiting payment first — this is where money is at risk */}
      {awaiting.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-deep/60">
            Awaiting payment
          </h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {awaiting.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                services={services}
                offers={offers}
                isAdmin={user?.role === "ADMIN"}
                onChanged={load}
              />
            ))}
          </div>
        </section>
      )}

      {inService.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-deep/60">
            In the bay
          </h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {inService.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                services={services}
                isAdmin={user?.role === "ADMIN"}
                offers={offers}
                onChanged={load}
              />
            ))}
          </div>
        </section>
      )}

      {!loading && jobs.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-steel/40 py-16 text-center">
          <p className="font-semibold">Nothing in the queue</p>
          <p className="mt-1 text-sm text-deep/60">
            Log a car in when the next one arrives.
          </p>
        </div>
      )}
    </div>
  );
}