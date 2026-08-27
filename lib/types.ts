// lib/types.ts

/**
 * Shapes returned by the API routes. Kept in one file so a change to
 * serializeJob() surfaces as a type error in every consumer rather
 * than as an undefined at runtime on a tablet in a wash bay.
 */

export type Role = "ADMIN" | "CASHIER";

export type JobStatus =
  | "IN_SERVICE"
  | "AWAITING_PAYMENT"
  | "COMPLETED"
  | "WRITTEN_OFF"
  | "CANCELLED";

export type PaymentMethod = "MPESA" | "CASH";

export type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "CANCELLED";

export type ServiceOption = {
  id: string;
  name: string;
  description: string | null;
  price: string;
};

export type JobItem = {
  id: string;
  name: string;
  price: string;
  addedByStaff: boolean;
};

export type JobPayment = {
  id: string;
  method: PaymentMethod;
  amount: string;
  status: PaymentStatus;
  mpesaReceiptNumber: string | null;
  paidAt: string | null;
};

export type Job = {
  id: string;
  jobNumber: string;
  plateNumber: string;
  customerPhone: string | null;
  status: JobStatus;
  initiatedBy: "CUSTOMER" | "STAFF";
  hasStaffAdditions: boolean;
  staffNote: string | null;
  createdBy: { id: string; name: string } | null;
  closedBy: { id: string; name: string } | null;
  serviceEndedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  items: JobItem[];
  payments: JobPayment[];
  total: string;
  paid: string;
  balance: string;
};

// ── /api/jobs/lookup ────────────────────────────────────

export type LookupResponse = {
  job: Job | null;
  plate?: string;
  services?: ServiceOption[];
  offers?: OfferOption[];
  settled?: boolean;
};

export type OfferOption = {
  id: string;
  name: string;
  description: string | null;
  price: string;
  discountPercent: string | null;
  basisServiceId: string | null;
  basisService: { id: string; name: string; price: string } | null;
  startsAt: string | null;
  endsAt: string | null;
};

// ── /api/payments/stk ───────────────────────────────────

export type StkResponse = {
  paymentId: string;
  jobId?: string;
  amount: string;
  message: string;
  alreadyPending?: boolean;
};

// ── /api/payments/:id/status ────────────────────────────

export type PaymentStatusResponse = {
  paymentId: string;
  status: PaymentStatus;
  amount: string;
  mpesaReceiptNumber: string | null;
  paidAt: string | null;
  job: {
    id: string;
    jobNumber: string;
    plateNumber: string;
    status: JobStatus;
    total: string;
    paid: string;
    balance: string;
  } | null;
  receipt: {
    receiptNumber: string;
    totalAmount: string;
    issuedAt: string;
  } | null;
};

// ── /api/auth/me ────────────────────────────────────────

export type SessionUser = {
  id: string;
  name: string;
  role: Role;
};