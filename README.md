# Clean Republiq Auto Wash

Centralised payment and management system for a single-branch car wash in Nairobi.

Customers scan a QR sticker, enter their number plate, and pay by M-Pesa. Staff log cars in, add work mid-wash, take cash, and settle jobs from a tablet. The owner sees revenue, service mix, offer performance, and what's still owed.

---

## How it actually works

**Service first, payment after.** A car is washed, then billed. This removes the "customer under-declares what they had done" problem entirely

### The customer's side

QR stickers are placed around the wash. The customer scans one on their phone, enters their number plate, and the system finds the open job for that plate and shows what they owe. They pay with an M-Pesa STK Push prompt on their own phone.

If no attendant has logged the car in, the customer can declare the services they had and pay anyway. The job is then created from what they declared.

### The staff side

The attendant works from a tablet. They log a car in against its plate, add services as the work grows (the customer decides halfway through that they want the engine bay done too), and settle the job at the end. Customers who pay cash are recorded by the cashier instead of going through M-Pesa.

### Job lifecycle

A job is **open** while the car is being worked on and until it is settled. An open job can be found by plate lookup for **6 hours**, which covers a long wash and a customer who wanders off before paying, without letting a stale job from last week capture today's visit. Once the balance reaches zero the job is settled and gets a `completedAt` timestamp. Unpaid jobs the owner decides to give up on are written off, not deleted.

### Payments

| Method | Who records it | Notes |
|---|---|---|
| M-Pesa (STK Push) | The customer, on their own phone | Confirmed by the Daraja callback |
| Cash | The cashier | Recorded against the job's balance |

Payments are applied against the job's outstanding balance. Cash overpayment is refused (see below), so the amount recorded is never more than what's owed.

---

## Offers and discounts

Offers are managed by the owner under **Services, offers, prices**. The cashier can apply them to a job but cannot create or edit them.

Each offer is entered as a percentage, so the owner thinks in "20% off" rather than "KES 400 off". When the offer is applied to a job, the discounted price is **resolved on the server at that moment and stored as an absolute amount** on the job item. The percentage is kept alongside it as metadata for reporting and for pre-filling the edit form, but it is never used to recompute a price afterwards.

This has a practical consequence: if the owner later changes an offer from 20% to 30%, or changes the underlying service price, jobs already created keep the price they were billed at. Old receipts always match what the customer actually paid.

Offers can be deactivated but not deleted once used, for the same audit-trail reasons as services (see below).

The dashboard reports **offer performance**: how often each offer was used and what it contributed to revenue, so the owner can tell which promotions are earning their keep.

<!-- TODO: fill in what only the code knows:
  - What an offer attaches to (a single service, a bundle, a whole job?)
  - Whether offers have start/end dates or are on/off only
  - Whether a cashier can apply an offer mid-job or only when logging the car in
  - Whether offers can stack, or one per job
  - Whether customers who self-declare on their phone can see or claim offers
-->

---

## Reporting

Owner-only. The dashboard shows revenue over time, the mix of services sold, offer performance, and the outstanding balance across open and unsettled jobs. Everything is bucketed by East Africa Time (see the timezone note below).

Cashiers see per-transaction detail: transaction list, printable receipts, and a vehicle history showing previous visits for a plate.

---

## Stack

| | |
|---|---|
| Framework | Next.js (App Router) |
| Language | TypeScript |
| Database | MySQL via Prisma 7 + `@prisma/adapter-mariadb` |
| Auth | JWT in an httpOnly cookie (`jose`), bcrypt hashes |
| Styling | Tailwind v4, design tokens in `globals.css` |
| Payments | Safaricom Daraja (M-Pesa STK Push) |
| Charts | Hand-rolled SVG/CSS — no charting library |

---

## Setup

### Requirements

- Node 20+
- A MySQL 8 database
- Daraja credentials (sandbox to develop, production to go live)

### Install

```bash
npm install
```

### Environment

Copy the example env file and fill it in. You will need the database connection string, a secret for signing JWTs, and your Daraja credentials (consumer key and secret, shortcode, passkey) plus the callback URL.

Daraja has to reach your callback over public HTTPS, so on a local machine you will need a tunnel (ngrok or similar) pointed at your dev server for STK Push confirmations to arrive.

<!-- TODO: list the exact variable names from .env.example -->

### Database

```bash
npx prisma generate
npx prisma migrate deploy      # or migrate dev in development
npx prisma db seed
```

The seed creates the first admin, default settings, and a placeholder rate card. Replace the prices with the client's real ones before launch.

### Run

```bash
npm run dev
```

---

## Roles

| | Cashier | Owner |
|---|---|---|
| Queue, take cash, add services | ✓ | ✓ |
| Transactions, receipts, vehicle history | ✓ | ✓ |
| Write off an unpaid job | | ✓ |
| Dashboard, reports | | ✓ |
| Services, offers, prices | | ✓ |
| Staff accounts, settings, audit log | | ✓ |

---

## Things that are deliberate

**No hard deletes.** Users, services and offers deactivate rather than delete, because `recordedById`, `createdById` and `job_items.service_id` all have to keep resolving for the audit trail and old receipts to work. A service that has never been used on a job *can* be deleted — that's the typo case.

**Timezone.** The business runs on East Africa Time; the server may not. Every daily bucket and "today" boundary in `lib/reports.ts` shifts explicitly by +3, and revenue is bucketed in JavaScript rather than SQL. Grouping in MySQL would file every evening payment on the following day.

**Cash overpayment is refused.** The cashier records the balance and hands back change. Tracking change-due would mean a ledger this project doesn't need.

**Refunds are out of scope.** Cancelling a job with money on it, or removing an item below what's been paid, both fail with an explanation. Those are handled in cash, outside the system.

**Audit log is append-only.** No endpoint edits or deletes a row. An editable audit trail isn't one.

**Offers store an absolute price.** The percentage rides along as metadata so the owner edits "20%" rather than "KES 400", but the price is resolved server-side at creation and never recomputed.

---

## Planned

**Exit barrier.** An ANPR camera reads the plate and the gate opens only for a settled job. The data model already supports it — normalised plates, `completedAt` timestamps, and a single `getOpenJobForPlate()` used by every consumer. The addition is an integration endpoint and probably a `gate_events` table.

**Multiple branches.** The system is deliberately single-branch for now. Multi-branch support is deferred until there is a client who needs it.

**Other car washes.** The longer-term aim is to offer this as a product to other Kenyan car washes, not only as a one-off build for Clean Republiq.

## Licenced by Ubiru Systems