// Seats, meals, assistance and add-ons on a flight booking: what was chosen,
// what is sent to the server and what it costs. Shared by the booking page and
// the booking details.
//
// Choices are kept per passenger and flight: choices[passenger][flight] =
// { seat, seatNumber, meal, assistance, note }, where seat, meal and
// assistance hold a service code of the catalogue.

/** The catalogue's code for "this exact seat". */
export const SEAT_NUMBER = "SEAT";

export const KINDS = ["seat", "meal", "assistance"];

/** Every flight of a trip, in the positions the booking request uses. */
export const tripFlights = (rec) =>
  (rec?.legs || []).flatMap((leg, legIndex) =>
    (leg?.segments || []).map((s, segmentIndex) => ({
      legIndex,
      segmentIndex,
      label: `${s.marketingCarrier || ""}${s.flightNumber || ""} ${
        s.departureAirportCode || s.from || ""
      } → ${s.arrivalAirportCode || s.to || ""}`.trim(),
      departure: s.departureDateTime || null,
    })),
  );

/** YYYY-MM-DD of the first flight; decides which add-on prices apply. */
export const departureDate = (rec) => tripFlights(rec)[0]?.departure?.slice(0, 10) || null;

/** The services of one kind that this passenger can ask for. */
export const servicesFor = (services, kind, passengerType) =>
  (services || []).filter(
    (s) => s.kind === kind.toUpperCase() && s.passengerTypes.includes(passengerType),
  );

const needsNote = (services, code) => !!services?.find((s) => s.code === code)?.note;

export const choiceAt = (choices, passenger, flight) => choices?.[passenger]?.[flight] || {};

export const withChoice = (choices, passenger, flight, key, value) => ({
  ...choices,
  [passenger]: {
    ...choices?.[passenger],
    [flight]: { ...choiceAt(choices, passenger, flight), [key]: value },
  },
});

/** The first flight's choices on all flights. A seat number only means something on its own flight. */
export const copyToAllFlights = (choices, passenger, flightCount) => {
  const first = choiceAt(choices, passenger, 0);
  const copied = { 0: first };
  for (let flight = 1; flight < flightCount; flight += 1) {
    const { seat, seatNumber } = choiceAt(choices, passenger, flight);
    copied[flight] = first.seat === SEAT_NUMBER ? { ...first, seat, seatNumber } : first;
  }
  return { ...choices, [passenger]: copied };
};

export const hasChoices = (choices) =>
  Object.values(choices || {}).some((flights) =>
    Object.values(flights).some((c) => KINDS.some((k) => c[k])),
  );

/** What the server expects: one entry per request, by passenger and flight position. */
export const extrasPayload = (choices, flights, services) => {
  const out = [];
  Object.entries(choices || {}).forEach(([passenger, byFlight]) => {
    Object.entries(byFlight).forEach(([flight, c]) => {
      const f = flights[flight];
      if (!f) return;
      KINDS.forEach((kind) => {
        if (!c[kind]) return;
        out.push({
          code: c[kind],
          passengerIndex: Number(passenger),
          legIndex: f.legIndex,
          segmentIndex: f.segmentIndex,
          seatNumber: c[kind] === SEAT_NUMBER ? cleanSeat(c.seatNumber) : null,
          note: needsNote(services, c[kind]) ? c.note.trim() : null,
        });
      });
    });
  });
  return out;
};

const cleanSeat = (raw) => (raw || "").replace(/\s/g, "").toUpperCase().replace(/^0+/, "");

export const extraField = (passenger, flight, key) => `extras.${passenger}.${flight}.${key}`;

/** Messages by field, see extraField. The server checks the same. */
export const extrasErrors = (choices, services) => {
  const errors = {};
  const seats = {};
  Object.entries(choices || {}).forEach(([passenger, byFlight]) => {
    Object.entries(byFlight).forEach(([flight, c]) => {
      if (c.seat === SEAT_NUMBER) {
        const field = extraField(passenger, flight, "seatNumber");
        const seat = cleanSeat(c.seatNumber);
        if (!/^[1-9]\d?[A-HJ-L]$/.test(seat)) errors[field] = "Enter a seat like 12A";
        else if (seats[`${flight}/${seat}`]) errors[field] = "Already chosen for another passenger";
        seats[`${flight}/${seat}`] = true;
      }
      // The airline only takes plain letters and digits, so other text would arrive empty.
      if (needsNote(services, c.assistance) && !/[A-Za-z0-9]/.test(c.note || "")) {
        errors[extraField(passenger, flight, "note")] = "Say what help is needed";
      }
    });
  });
  return errors;
};

/** The chosen add-ons at today's catalogue prices. `quantities` is { addonId: number }. */
export const addOnLines = (addOns, quantities) =>
  (addOns || [])
    .filter((a) => quantities?.[a.addonId] > 0)
    .map((a) => {
      const quantity = quantities[a.addonId];
      // In whole cents: 0.1 * 3 is not 0.3 in JavaScript.
      const amount = (Math.round(Number(a.unitPrice) * 100) * quantity) / 100;
      return { ...a, quantity, amount };
    });

export const sumAmounts = (...amounts) =>
  amounts.reduce((cents, a) => cents + Math.round(Number(a || 0) * 100), 0) / 100;

export const addOnsPayload = (lines) =>
  lines.map((l) => ({ addonId: l.addonId, quantity: l.quantity, unitPrice: l.unitPrice }));

const STATUS = {
  QUEUED: { label: "Being sent", variant: "secondary" },
  FAILED: { label: "Not sent", variant: "danger" },
  REQUESTED: { label: "Waiting for the airline", variant: "warning", text: "dark" },
  CONFIRMED: { label: "Confirmed by the airline", variant: "success" },
  DECLINED: { label: "Declined by the airline", variant: "danger" },
  PAYMENT_NEEDED: { label: "Airline asks for payment", variant: "warning", text: "dark" },
  REMOVED: { label: "Removed", variant: "light", text: "dark" },
  ORDERED: { label: "Ordered", variant: "success" },
};

export const extraStatus = (status) =>
  STATUS[status] || { label: status || "Unknown", variant: "secondary" };

/** Requests the airline has not seen. They can be sent again. */
export const isUnsent = (extra) => extra.status === "FAILED" || extra.status === "QUEUED";

/** Anything that is on the airline's booking, or should be, can be taken off again. */
export const canRemove = (extra) => extra.kind !== "ADD_ON" && extra.status !== "REMOVED";
