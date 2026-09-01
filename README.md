# Clean Republiq Auto Wash

Centralised payment and management system for a single-branch car wash in Nairobi.

Customers scan a QR sticker, enter their number plate, and pay by M-Pesa. Staff log cars in, add work mid-wash, take cash, and settle jobs from a tablet. The owner sees revenue, service mix, offer performance, and what's still owed.

---

## How it actually works

**Service first, payment after.** A car is washed, then billed. This removes the "customer under-declares what they had done" problem entirely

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

## Staff passwords

New accounts get a generated password: first four letters of the surname plus the last four digits of the phone. "Grace Wanjiku" on 0712345678 becomes **Wanj5678**. It's shown once so the owner can read it out.

That string is derivable by anyone who knows the person, so the account is flagged `mustChangePassword`, the staff list shows who still hasn't changed theirs, and the change-password endpoint refuses the generated pattern as a new password. It's a delivery mechanism, not a credential.

There is no email reset. A cashier who forgets asks the owner, who resets from the staff page.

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

## Licenced by Ubiru Systems