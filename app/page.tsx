import Link from "next/link";

/**
 * Public marketing page. The QR code does NOT point here — it points
 * at /pay, because a customer with a dripping car shouldn't have to
 * click through a hero section to settle a bill.
 */

const services = [
  { name: "Basic wash", detail: "Exterior wash, rinse, dry", from: 500 },
  { name: "Full wash", detail: "Exterior, interior wipe-down, tyres", from: 800 },
  { name: "Interior cleaning", detail: "Vacuum, seats, dashboard, mats", from: 700 },
  { name: "Engine wash", detail: "Degrease, rinse, dry", from: 1000 },
  { name: "Full detailing", detail: "Cut, polish, wax, interior deep clean", from: 3500 },
  { name: "SUV / 4x4", detail: "Larger bodies, priced by size", from: 1200 },
];

export default function HomePage() {
  return (
    <main className="min-h-screen">
      {/* Hero — the plate is the thesis: your car, identified, done, paid */}
      <section className="bg-ink text-foam">
        <div className="mx-auto max-w-5xl px-6 py-20 sm:py-28">
          <p className="mb-6 text-sm font-semibold uppercase tracking-[0.2em] text-rinse">
            Nairobi
          </p>

          <h1 className="max-w-2xl text-4xl leading-[1.05] sm:text-6xl">
            Leave the queue.
            <br />
            Pay from your phone.
          </h1>

          <p className="mt-6 max-w-lg text-lg text-steel">
            Clean Republiq washes it, you scan the code, M-Pesa does the rest.
            A receipt lands before you pull out of the bay.
          </p>

          <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href="/pay" className="btn btn-primary">
              Pay for a wash
            </Link>
            <span className="text-sm text-steel">
              or scan the code at the bay
            </span>
          </div>

          {/* The plate motif, introduced here so /pay feels familiar */}
          <div className="mt-16 flex items-center gap-4">
            <span className="plate plate-lg">KDA 123A</span>
            <div className="text-sm text-steel">
              <p className="font-semibold text-foam">Your plate is your account.</p>
              <p>No sign-up. We find your bill by number plate.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Services */}
      <section className="mx-auto max-w-5xl px-6 py-16 sm:py-24">
        <h2 className="text-3xl sm:text-4xl">What we wash</h2>
        <p className="mt-3 max-w-md text-steel">
          Prices start here and move with the size of the vehicle. The
          attendant confirms the exact figure before you pay.
        </p>

        <ul className="mt-10 grid gap-px overflow-hidden rounded-xl bg-steel/30 sm:grid-cols-2">
          {services.map((service) => (
            <li
              key={service.name}
              className="flex items-baseline justify-between gap-6 bg-foam p-5"
            >
              <div>
                <h3 className="text-lg font-bold">{service.name}</h3>
                <p className="text-sm text-deep/70">{service.detail}</p>
              </div>
              <p className="whitespace-nowrap text-sm font-semibold text-deep">
                from {service.from.toLocaleString("en-KE")}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* How it works — genuinely sequential, so the numbering earns itself */}
      <section className="bg-deep text-foam">
        <div className="mx-auto max-w-5xl px-6 py-16 sm:py-24">
          <h2 className="text-3xl sm:text-4xl">How paying works</h2>

          <ol className="mt-10 grid gap-8 sm:grid-cols-3">
            {[
              {
                step: "01",
                title: "We wash",
                body: "Drive in. The attendant logs your plate and gets to work.",
              },
              {
                step: "02",
                title: "You scan",
                body: "When it's done, scan the code. Your bill is already there.",
              },
              {
                step: "03",
                title: "M-Pesa confirms",
                body: "Enter your PIN. The receipt is issued the moment payment clears.",
              },
            ].map((item) => (
              <li key={item.step}>
                <span className="font-display text-sm font-bold tracking-[0.2em] text-rinse">
                  {item.step}
                </span>
                <h3 className="mt-3 text-xl">{item.title}</h3>
                <p className="mt-2 text-sm text-foam/70">{item.body}</p>
              </li>
            ))}
          </ol>

          <p className="mt-12 text-sm text-foam/60">
            Paying cash? The cashier records it against your plate, and you
            get the same receipt.
          </p>
        </div>
      </section>

      {/* Find us */}
      <section className="mx-auto max-w-5xl px-6 py-16 sm:py-24">
        <h2 className="text-3xl sm:text-4xl">Find us</h2>
        <dl className="mt-8 grid gap-8 sm:grid-cols-3">
          <div>
            <dt className="text-sm font-semibold uppercase tracking-wider text-steel">
              Where
            </dt>
            <dd className="mt-2 text-lg">
              {/* TODO: client to supply exact address */}
              Nairobi
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold uppercase tracking-wider text-steel">
              Open
            </dt>
            <dd className="mt-2 text-lg">
              Mon–Sat 7:00–19:00
              <br />
              Sun 8:00–17:00
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold uppercase tracking-wider text-steel">
              Call
            </dt>
            <dd className="mt-2 text-lg">
              {/* TODO: client to supply */}
              07XX XXX XXX
            </dd>
          </div>
        </dl>
      </section>

      <footer className="border-t border-steel/30">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-6 py-8 text-sm text-deep/70 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Clean Republiq Auto Wash</p>
          <Link href="/login" className="hover:text-deep">
            Staff sign in
          </Link>
        </div>
      </footer>
    </main>
  );
}