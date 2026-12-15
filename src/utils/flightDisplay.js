/**
 * How a flight recommendation reads on the search results, fare options and
 * booking pages. Everything comes from what Amadeus sent: when it is silent
 * the page says so, it never fills in a likely value.
 */

/** Keyed by the backend's FlightRefundStatus. `variant` is a Bootstrap colour. */
const REFUND = {
  REFUNDABLE: {
    label: "Refundable",
    variant: "success",
    note: "Refunds follow the airline's fare rules.",
  },
  PENALTY_APPLIES: {
    label: "Penalty applies",
    variant: "warning",
    note: "Cancelling or changing costs a penalty. The fare rules give the amount.",
  },
  NON_REFUNDABLE_AFTER_DEPARTURE: {
    label: "Non-refundable after departure",
    variant: "warning",
    note: "No refund once the trip has started. For earlier cancellation, see the fare rules.",
  },
  NON_REFUNDABLE: {
    label: "Non-refundable",
    variant: "danger",
    note: "The fare is not returned if the ticket is cancelled.",
  },
  CHECK_RULES: {
    label: "Check fare rules",
    variant: "secondary",
    note: "The airline did not say whether this fare can be refunded.",
  },
};

export const REFUND_FILTER_OPTIONS = Object.entries(REFUND).map(([value, r]) => ({
  value,
  label: r.label,
}));

/** The refund status code of a search price, a priced fare or a fare family. */
export const refundStatusOf = (fare) =>
  REFUND[fare?.refundStatus] ? fare.refundStatus : "CHECK_RULES";

export const refundInfo = (fare) => REFUND[refundStatusOf(fare)];

/** Dark text only where Bootstrap's background is too light for white. */
export const refundBadgeText = (info) => (info.variant === "warning" ? "dark" : undefined);

/** 765 → "12h 45m"; null when the length is not known. */
export const minutesText = (minutes) => {
  if (minutes == null || !Number.isFinite(Number(minutes))) return null;
  const total = Math.round(Number(minutes));
  return `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, "0")}m`;
};

/**
 * Travel time of one direction, as Amadeus gives it. It cannot be worked out
 * from the two clock times, which are local to different airports.
 */
export const legDuration = (leg) => minutesText(leg?.elapsedMinutes);

const codeFrom = (s) => s?.departureAirportCode || s?.from || null;
const codeTo = (s) => s?.arrivalAirportCode || s?.to || null;

/**
 * Connections where the next flight leaves from another airport, so the
 * traveller has to cross the city.
 * @returns {{index: number, from: string, to: string}[]} index = the flight before the change
 */
export const airportChanges = (leg) => {
  const segments = leg?.segments || [];
  const changes = [];
  for (let i = 0; i < segments.length - 1; i++) {
    const from = codeTo(segments[i]);
    const to = codeFrom(segments[i + 1]);
    if (from && to && from !== to) changes.push({ index: i, from, to });
  }
  return changes;
};

/** "25 kg", or one entry per direction when they differ. Null when not stated. */
export const checkedBaggageText = (rec) => {
  const legs = rec?.legs || [];
  const stated = legs.map((l) => l.checkedBaggage || null);
  if (!stated.some(Boolean)) return null;
  if (stated.every((b) => b === stated[0])) return stated[0];
  return legs
    .map((l, i) => `${l.from} to ${l.to}: ${stated[i] || "as per airline"}`)
    .join(", ");
};

/** Each direction as one trip, from its first departure to its last arrival. */
export const journeyLegs = (rec) =>
  (rec?.legs || [])
    .filter((leg) => leg?.segments?.length)
    .map((leg) => {
      const first = leg.segments[0];
      const last = leg.segments[leg.segments.length - 1];
      const stops = leg.segments.length - 1;
      return {
        fromCode: codeFrom(first),
        fromCity: first.departureCityName || null,
        fromTerminal: first.departureTerminal || null,
        toCode: codeTo(last),
        toCity: last.arrivalCityName || null,
        toTerminal: last.arrivalTerminal || null,
        departure: first.departureDateTime,
        arrival: last.arrivalDateTime,
        duration: legDuration(leg),
        stopsLabel: stops === 0 ? "Non-stop" : `${stops} stop${stops > 1 ? "s" : ""}`,
        flights: leg.segments
          .map((s) => `${s.marketingCarrier || ""}${s.flightNumber || ""}`)
          .filter(Boolean)
          .join(", "),
      };
    });

/**
 * Trip type as flight_booking.trip_type stores it. Coming back to another
 * airport of the same city (out of Heathrow, back to Gatwick) is a round trip.
 */
export const tripTypeOf = (rec) => {
  const legs = journeyLegs(rec);
  if (legs.length <= 1) return "ONE_WAY";
  const [out, back] = legs;
  const returns =
    back.toCode === out.fromCode || (!!out.fromCity && back.toCity === out.fromCity);
  return legs.length === 2 && returns ? "ROUND_TRIP" : "MULTI_CITY";
};
