// app/(closed)/reports/page.tsx

"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatKES } from "@/lib/format";

/**
 * The owner's report. Filters do the work; the output is designed to
 * be printed.
 *
 * Print rather than a generated PDF: the browser's print dialogue
 * already saves to PDF, chooses paper size, and handles page breaks —
 * a PDF library would add weight to do the same job worse.
 */

type Row = {
  id: string;
  date: string;
  jobNumber: string;
  plateNumber: string;
  services: string[];
  amount: string;
  method: string;
  status: string;
  reference: string | null;
  recordedBy: string | null;
  source: string;
};

type Report = {
  range: { from: string; to: string; label: string };
  truncated: boolean;
  rows: Row[];
  summary: {
    total: string;
    count: number;
    jobs: number;
    average: string;
    mpesa: { amount: string; count: number };
    cash: { amount: string; count: number };
  };
  byService: { id: string; name: string; count: number; billed: string }[];
  byCashier: { id: string; name: string; amount: string; count: number }[];
  byDay: { date: string; amount: string }[];
};

type Health = {
  jobs: { completed: number; cancelled: number; selfDeclared: number; peakHour: string | null };
  outstanding: { count: number; total: string };
  mpesaHealth: { failed: number; cancelledByCustomer: number; succeeded: number };
};


type Service = { id: string; name: string };
type Staff = { id: string; name: string; role: string };

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "Last 30 days" },
  { value: "year", label: "This year" },
  { value: "custom", label: "Custom range" },
];

export default function ReportsPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
const [health, setHealth] = useState<Health | null>(null);
  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [cashierId, setCashierId] = useState("");
  const [initiatedBy, setInitiatedBy] = useState("");
  const [plate, setPlate] = useState("");

  const buildParams = useCallback(() => {
    const search = new URLSearchParams();

    if (period === "custom") {
      if (from) search.set("from", from);
      if (to) search.set("to", to);
    } else {
      search.set("period", period);
    }

    if (method) search.set("method", method);
    if (status) search.set("status", status);
    if (serviceId) search.set("serviceId", serviceId);
    if (cashierId) search.set("cashierId", cashierId);
    if (initiatedBy) search.set("initiatedBy", initiatedBy);
    if (plate.trim()) search.set("plate", plate.trim());

    return search;
  }, [period, from, to, method, status, serviceId, cashierId, initiatedBy, plate]);

  const run = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      setReport(
        await api.get<Report>(`/api/reports/detailed?${buildParams().toString()}`)
      );
    } catch {
      setError("Couldn't build the report.");
    } finally {
      setLoading(false);
    }
    const [detailed, summary] = await Promise.all([
        api.get<Report>(`/api/reports/detailed?${buildParams().toString()}`),
        api.get<Health>(`/api/reports/summary?${buildParams().toString()}`),
      ]);
      setReport(detailed);
      setHealth(summary);
  }, [buildParams]);

  // Reference data for the dropdowns — fetched once
  useEffect(() => {
    (async () => {
      try {
        const [serviceData, staffData] = await Promise.all([
          api.get<{ services: Service[] }>("/api/services?includeInactive=true"),
          api.get<{ users: Staff[] }>("/api/users"),
        ]);
        setServices(serviceData.services);
        setStaff(staffData.users);
      } catch {
        // Dropdowns degrade to "All"; the report still works
      }
    })();
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function reset() {
    setPeriod("month");
    setFrom("");
    setTo("");
    setMethod("");
    setStatus("");
    setServiceId("");
    setCashierId("");
    setInitiatedBy("");
    setPlate("");
  }

  const activeFilters = [
    method && `Method: ${method === "MPESA" ? "M-Pesa" : "Cash"}`,
    status && `Status: ${status}`,
    serviceId && `Service: ${services.find((s) => s.id === serviceId)?.name}`,
    cashierId && `Cashier: ${staff.find((s) => s.id === cashierId)?.name}`,
    initiatedBy &&
      `Source: ${initiatedBy === "STAFF" ? "Staff logged" : "Self-declared"}`,
    plate.trim() && `Plate: ${plate.trim().toUpperCase()}`,
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 print:max-w-none print:p-0">
      {/* Screen header */}
      <header className="mb-5 print:hidden">
        <h1 className="text-2xl">Reports</h1>
        <p className="text-sm text-deep/60">
          Filter, then print or save as PDF.
        </p>
      </header>

      {/* Filters — hidden on paper */}
      <section className="rounded-xl border border-steel/30 bg-white p-4 print:hidden">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Period">
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              className="input"
            >
              {PERIODS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          {period === "custom" && (
            <>
              <Field label="From">
                <input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  className="input"
                />
              </Field>
              <Field label="To">
                <input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  className="input"
                />
              </Field>
            </>
          )}

          <Field label="Payment method">
            <select
              value={method}
              onChange={(event) => setMethod(event.target.value)}
              className="input"
            >
              <option value="">All</option>
              <option value="MPESA">M-Pesa</option>
              <option value="CASH">Cash</option>
            </select>
          </Field>

          <Field label="Service">
            <select
              value={serviceId}
              onChange={(event) => setServiceId(event.target.value)}
              className="input"
            >
              <option value="">All services</option>
              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Cash taken by">
            <select
              value={cashierId}
              onChange={(event) => setCashierId(event.target.value)}
              className="input"
            >
              <option value="">Anyone</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Job source">
            <select
              value={initiatedBy}
              onChange={(event) => setInitiatedBy(event.target.value)}
              className="input"
            >
              <option value="">Any</option>
              <option value="STAFF">Logged by staff</option>
              <option value="CUSTOMER">Customer self-declared</option>
            </select>
          </Field>

          <Field label="Payment status">
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="input"
            >
              <option value="">Settled only</option>
              <option value="ALL">Everything</option>
              <option value="FAILED">Failed</option>
              <option value="CANCELLED">Cancelled by customer</option>
              <option value="PENDING">Pending</option>
            </select>
          </Field>

          <Field label="Plate">
            <input
              value={plate}
              onChange={(event) => setPlate(event.target.value)}
              placeholder="KDA 123A"
              className="input"
            />
          </Field>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary !min-h-12" onClick={run}>
            {loading ? "Building…" : "Run report"}
          </button>
          <button onClick={reset} className="btn-outline">
            Reset
          </button>
          <button
            onClick={() => window.print()}
            className="btn-outline"
            disabled={!report}
          >
            Print / save as PDF
          </button>
        </div>
      </section>

      {error && (
        <p className="mt-4 text-sm font-medium text-red-700">{error}</p>
      )}

      {report && (
        <article className="mt-6 space-y-6 print:mt-0">
          {/* Paper header — only visible when printing */}
          <header className="hidden print:block">
            <h1 className="text-xl font-bold">Clean Republiq Auto Wash</h1>
            <p className="text-sm">
              {report.range.label} ·{" "}
              {new Date(report.range.from).toLocaleDateString("en-GB")} –{" "}
              {new Date(report.range.to).toLocaleDateString("en-GB")}
            </p>
            {activeFilters.length > 0 && (
              <p className="mt-1 text-xs">{activeFilters.join(" · ")}</p>
            )}
            <p className="mt-1 text-xs">
              Generated {new Date().toLocaleString("en-GB")}
            </p>
          </header>

          {/* Screen-only filter summary */}
          {activeFilters.length > 0 && (
            <div className="flex flex-wrap gap-2 print:hidden">
              {activeFilters.map((label) => (
                <span
                  key={label}
                  className="rounded-full bg-rinse/15 px-3 py-1 text-xs font-semibold"
                >
                  {label}
                </span>
              ))}
            </div>
          )}

          {report.truncated && (
            <p className="rounded-lg bg-plate/30 px-4 py-3 text-sm print:hidden">
              Showing the first 2,000 payments. Narrow the range for a
              complete report.
            </p>
          )}

          {/* Totals */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4 print:gap-2">
            <Stat label="Collected" value={formatKES(report.summary.total)} emphasis />
            <Stat label="M-Pesa" value={formatKES(report.summary.mpesa.amount)} hint={`${report.summary.mpesa.count} payments`} />
            <Stat label="Cash" value={formatKES(report.summary.cash.amount)} hint={`${report.summary.cash.count} payments`} />
            <Stat label="Average per car" value={formatKES(report.summary.average)} hint={`${report.summary.jobs} cars`} />
          </section>

                    {health && (
            <Panel title="Business health">
              <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-deep/60">Still owed</dt>
                  <dd className="font-bold">
                    {formatKES(health.outstanding.total)}
                    <span className="ml-1 font-normal text-deep/60">
                      ({health.outstanding.count} cars)
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-deep/60">Busiest hour</dt>
                  <dd className="font-bold">{health.jobs.peakHour ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-deep/60">Self-declared jobs</dt>
                  <dd className="font-bold">{health.jobs.selfDeclared}</dd>
                </div>
                <div>
                  <dt className="text-deep/60">M-Pesa attempts failed</dt>
                  <dd className="font-bold">
                    {health.mpesaHealth.failed + health.mpesaHealth.cancelledByCustomer}
                    <span className="ml-1 font-normal text-deep/60">
                      of {health.mpesaHealth.succeeded + health.mpesaHealth.failed + health.mpesaHealth.cancelledByCustomer}
                    </span>
                  </dd>
                </div>
              </dl>
            </Panel>
          )}

          {/* By service */}
          {report.byService.length > 0 && (
            <Panel title="By service">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-steel/30 text-left text-xs uppercase tracking-wider text-deep/60">
                    <th className="py-2">Service</th>
                    <th className="py-2 text-right">Times</th>
                    <th className="py-2 text-right">Billed</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byService.map((entry) => (
                    <tr key={entry.id} className="border-b border-steel/15">
                      <td className="py-2">{entry.name}</td>
                      <td className="py-2 text-right tabular-nums">
                        {entry.count}
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {formatKES(entry.billed)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}

          {/* Cash accountability */}
          {report.byCashier.length > 0 && (
            <Panel title="Cash handled by">
              <table className="w-full text-sm">
                <tbody>
                  {report.byCashier.map((entry) => (
                    <tr key={entry.id} className="border-b border-steel/15">
                      <td className="py-2">{entry.name}</td>
                      <td className="py-2 text-right tabular-nums">
                        {entry.count} payments
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {formatKES(entry.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}

          {/* Day by day */}
          {report.byDay.length > 1 && (
            <Panel title="Day by day">
              <table className="w-full text-sm">
                <tbody>
                  {report.byDay.map((entry) => (
                    <tr key={entry.date} className="border-b border-steel/15">
                      <td className="py-2">
                        {new Date(entry.date).toLocaleDateString("en-GB", {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {formatKES(entry.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}

          {/* Every row */}
          <Panel title={`Payments (${report.rows.length})`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-steel/30 text-left text-xs uppercase tracking-wider text-deep/60">
                  <th className="py-2">Date</th>
                  <th className="py-2">Plate</th>
                  <th className="py-2">Services</th>
                  <th className="py-2">Method</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.id} className="border-b border-steel/15">
                    <td className="py-2 whitespace-nowrap">
                      {new Date(row.date).toLocaleDateString("en-GB")}
                    </td>
                    <td className="py-2 font-semibold">{row.plateNumber}</td>
                    <td className="py-2">{row.services.join(", ")}</td>
                    <td className="py-2">
                      {row.method === "MPESA" ? "M-Pesa" : "Cash"}
                      {row.recordedBy && ` (${row.recordedBy})`}
                    </td>
                    <td className="py-2 text-right font-semibold tabular-nums">
                      {formatKES(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink font-bold">
                  <td className="py-2" colSpan={4}>
                    Total
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {formatKES(report.summary.total)}
                  </td>
                </tr>
              </tfoot>
            </table>

            {report.rows.length === 0 && (
              <p className="py-8 text-center text-sm text-deep/60">
                Nothing matches those filters.
              </p>
            )}
          </Panel>
        </article>
      )}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-deep/60">
        {label}
      </span>
      {children}
    </label>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-steel/30 bg-white p-4 print:break-inside-avoid print:rounded-none print:border-0 print:p-0">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-deep/60">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({
  label,
  value,
  hint,
  emphasis,
}: {
  label: string;
  value: string;
  hint?: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3 print:border print:border-steel/40 ${
        emphasis
          ? "border-transparent bg-ink text-foam print:bg-transparent print:text-ink"
          : "border-steel/30 bg-white"
      }`}
    >
      <p className="text-xs font-semibold uppercase tracking-wider opacity-70">
        {label}
      </p>
      <p className="mt-1 font-display text-lg font-extrabold tabular-nums">
        {value}
      </p>
      {hint && <p className="text-xs opacity-70">{hint}</p>}
    </div>
  );
}