// app/page.tsx

import Link from "next/link";
import { SiteFooter } from "@/components/site-chrome";
import { prisma } from "@/lib/prisma";
import { formatKES } from "@/lib/format";
import { getSetting } from "@/lib/settings";
import { OFFER_SELECT, liveOfferWhere, serializeOffer } from "@/lib/offers";

/**
 * Public marketing page. The QR stickers point at /pay, not here —
 * a customer with a dripping car shouldn't have to scroll past a
 * hero section to settle a bill.
 *
 * Prices and offers are read live, so the site can't disagree with
 * the signboard and nobody has to remember to take a promo down.
 */

export const revalidate = 300;

export default async function HomePage() {
  const [services, offerRows, phone, location] = await Promise.all([
    prisma.service.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, description: true, price: true },
    }),
    prisma.offer.findMany({
      where: liveOfferWhere(),
      orderBy: { name: "asc" },
      select: OFFER_SELECT,
    }),
    getSetting("business_phone", ""),
    getSetting("business_location", "Nairobi"),
  ]);

  const offers = offerRows.map(serializeOffer);

  // The sticker names one offer — the steepest, or the first flat
  // promo if none carry a percentage. A number with no service
  // attached tells the customer nothing they can act on.
  const headline = offers.reduce<(typeof offers)[number] | null>(
    (best, offer) => {
      if (!best) return offer;
      return Number(offer.discountPercent ?? 0) >
        Number(best.discountPercent ?? 0)
        ? offer
        : best;
    },
    null
  );

  const headlinePercent = Number(headline?.discountPercent ?? 0);
  const headlineService = headline?.basisService?.name ?? headline?.name ?? "";

  // Services already covered by a promo get struck through below
  const discounted = new Map(
    offers
      .filter((offer) => offer.basisServiceId)
      .map((offer) => [offer.basisServiceId!, offer])
  );

  return (
    <>
      <div className="bg-ink text-foam">
        <section className="mx-auto max-w-5xl px-5 py-20 sm:py-28">
          <p className="mb-6 text-sm font-semibold uppercase tracking-[0.2em] text-rinse">
            {location}
          </p>

          <h1 className="max-w-2xl text-4xl leading-[1.05] sm:text-6xl">
            Leave the queue.
            <br />
            Pay from your phone.
          </h1>

          <p className="mt-6 max-w-lg text-lg text-steel">
            We wash it, you scan the sticker, M-Pesa does the rest. A
            receipt lands before you pull out of the bay.
          </p>

          <div className="mt-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
            <Link href="/pay" className="btn btn-primary">
              Pay for a wash
            </Link>

            {/* In the flow rather than absolutely positioned — it can't
                collide with the headline, and nothing renders at all
                when no offer is running */}
            {headline && (
              <Link href="#services" className="offer-sticker max-w-[15rem]">
                {headlinePercent > 0 ? (
                  <span className="text-2xl font-extrabold">
                    {Math.round(headlinePercent)}% off
                  </span>
                ) : (
                  <span className="text-xl font-extrabold">
                    {formatKES(headline.price)}
                  </span>
                )}

                <span className="mt-1 text-sm font-bold uppercase tracking-wide">
                  {headlineService}
                </span>

                {offers.length > 1 && (
                  <span className="mt-1 text-[0.65rem] font-semibold uppercase tracking-widest opacity-70">
                    +{offers.length - 1} more offer
                    {offers.length > 2 ? "s" : ""}
                  </span>
                )}
              </Link>
            )}
          </div>

          {/* The plate motif, introduced here so /pay feels familiar */}
          <div className="mt-16 flex flex-wrap items-center gap-4">
            <span className="plate plate-lg">KDA 123A</span>
            <div className="text-sm text-steel">
              <p className="font-semibold text-foam">
                Your plate is your account.
              </p>
              <p>No sign-up. We find your bill by number plate.</p>
            </div>
          </div>
        </section>
      </div>

      {/* Services — offers ride along inside rather than taking their
          own full-width band above and pushing the rate card down */}
      <section id="services" className="mx-auto max-w-5xl px-5 py-16 sm:py-24">
        <h2 className="text-3xl sm:text-4xl">What we wash</h2>
        <p className="mt-3 max-w-md text-deep/70">
          Prices move with the size of the vehicle. The attendant
          confirms the exact figure before you pay.
        </p>

        {/* Compact strip, only when something is running */}
        {offers.length > 0 && (
          <div className="mt-8 flex flex-wrap gap-3">
            {offers.map((offer) => {
              const was = offer.basisService
                ? Number(offer.basisService.price)
                : null;
              const saving = was ? was - Number(offer.price) : 0;

              return (
                <div
                  key={offer.id}
                  className="flex items-center gap-3 rounded-full border-2 border-ink/15 bg-plate/30 py-2 pl-4 pr-3"
                >
                  <span className="text-sm font-bold">{offer.name}</span>

                  <span className="flex items-baseline gap-2 whitespace-nowrap">
                    {was !== null && (
                      <span className="text-xs text-deep/50 line-through">
                        {formatKES(was)}
                      </span>
                    )}
                    <span className="font-display text-base font-extrabold">
                      {formatKES(offer.price)}
                    </span>
                  </span>

                  {saving > 0 && (
                    <span className="rounded-full bg-ink px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-foam">
                      save {formatKES(saving)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {services.length === 0 ? (
          <p className="mt-8 text-deep/60">Rate card coming soon.</p>
        ) : (
          <ul className="mt-8 grid gap-px overflow-hidden rounded-xl bg-steel/30 sm:grid-cols-2">
            {services.map((service) => {
              const offer = discounted.get(service.id);

              return (
                <li
                  key={service.id}
                  className="flex items-baseline justify-between gap-6 bg-foam p-5"
                >
                  <div>
                    <h3 className="text-lg font-bold">{service.name}</h3>
                    {service.description && (
                      <p className="text-sm text-deep/70">
                        {service.description}
                      </p>
                    )}
                    {offer && (
                      <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-deep">
                        On offer
                      </p>
                    )}
                  </div>

                  <div className="whitespace-nowrap text-right">
                    {offer ? (
                      <>
                        <p className="text-sm text-deep/50 line-through">
                          {formatKES(service.price.toString())}
                        </p>
                        <p className="text-base font-bold text-deep">
                          {formatKES(offer.price)}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm font-semibold text-deep">
                        {formatKES(service.price.toString())}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* How paying works */}
      <section className="bg-deep text-foam">
        <div className="mx-auto max-w-5xl px-5 py-16 sm:py-24">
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
                body: "When it's done, scan a sticker. Your bill is already there.",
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
      <section id="find-us" className="mx-auto max-w-5xl px-5 py-16 sm:py-24">
        <h2 className="text-3xl sm:text-4xl">Find us</h2>

        <dl className="mt-8 grid gap-8 sm:grid-cols-3">
          <div>
            <dt className="text-sm font-semibold uppercase tracking-wider text-steel">
              Where
            </dt>
            <dd className="mt-2 text-lg">{location}</dd>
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
              {phone ? (
                <a href={`tel:+${phone}`} className="underline">
                  {`0${phone.slice(3)}`}
                </a>
              ) : (
                "—"
              )}
            </dd>
          </div>
        </dl>
      </section>

      <SiteFooter />
    </>
  );
}