import {
  addOnLines,
  addOnsPayload,
  copyToAllFlights,
  departureDate,
  extraField,
  extrasErrors,
  extrasPayload,
  hasChoices,
  servicesFor,
  sumAmounts,
  tripFlights,
  withChoice,
} from "./flightExtras";

const seg = (number, from, to, departure) => ({
  marketingCarrier: "EK",
  flightNumber: number,
  departureAirportCode: from,
  arrivalAirportCode: to,
  departureDateTime: departure,
});
const rec = {
  legs: [
    {
      segments: [
        seg("500", "DXB", "DOH", "2027-01-20T09:45:00"),
        seg("700", "DOH", "BOM", "2027-01-20T14:00:00"),
      ],
    },
    { segments: [seg("501", "BOM", "DXB", "2027-01-27T22:10:00")] },
  ],
};
const service = (code, kind, passengerTypes, note = null) => ({ code, kind, passengerTypes, note });
const services = [
  service("NSSW", "SEAT", ["ADT", "CHD"]),
  service("SEAT", "SEAT", ["ADT", "CHD"]),
  service("VGML", "MEAL", ["ADT", "CHD"]),
  service("BBML", "MEAL", ["INF"]),
  service("MAAS", "ASSISTANCE", ["ADT"], "What help is needed"),
];
const flights = tripFlights(rec);

/** choose([passenger, flight, key, value], …) */
const choose = (...steps) => steps.reduce((choices, step) => withChoice(choices, ...step), {});

test("flights keep the leg and segment positions of the booking request", () => {
  expect(flights.map((f) => [f.legIndex, f.segmentIndex, f.label])).toEqual([
    [0, 0, "EK500 DXB → DOH"],
    [0, 1, "EK700 DOH → BOM"],
    [1, 0, "EK501 BOM → DXB"],
  ]);
  expect(departureDate(rec)).toBe("2027-01-20");
  expect(tripFlights(null)).toEqual([]);
  expect(departureDate(null)).toBeNull();
});

test("each traveller sees only what is meant for them", () => {
  expect(servicesFor(services, "meal", "ADT").map((s) => s.code)).toEqual(["VGML"]);
  expect(servicesFor(services, "meal", "INF").map((s) => s.code)).toEqual(["BBML"]);
  expect(servicesFor(services, "seat", "INF")).toEqual([]);
});

test("nothing is sent until something is chosen", () => {
  const undone = choose([0, 0, "meal", "VGML"], [0, 0, "meal", ""]);
  [{}, undone].forEach((choices) => {
    expect(hasChoices(choices)).toBe(false);
    expect(extrasPayload(choices, flights, services)).toEqual([]);
  });
});

test("choices become one request each, on the right flight", () => {
  const choices = choose(
    [1, 2, "seat", "SEAT"],
    [1, 2, "seatNumber", " 012a"],
    [0, 0, "assistance", "MAAS"],
    [0, 0, "note", " Elderly "],
  );
  expect(extrasErrors(choices, services)).toEqual({});
  expect(extrasPayload(choices, flights, services)).toEqual([
    { code: "MAAS", passengerIndex: 0, legIndex: 0, segmentIndex: 0, seatNumber: null, note: "Elderly" },
    { code: "SEAT", passengerIndex: 1, legIndex: 1, segmentIndex: 0, seatNumber: "12A", note: null },
  ]);
});

test("a wrong or repeated seat and a missing explanation are reported on their field", () => {
  expect(extrasErrors(choose([0, 0, "seat", "SEAT"]), services)).toHaveProperty([
    extraField(0, 0, "seatNumber"),
  ]);
  const choices = choose(
    [0, 0, "seat", "SEAT"],
    [0, 0, "seatNumber", "12A"],
    [1, 0, "seat", "SEAT"],
    [1, 0, "seatNumber", "12a"],
    // The same seat on another flight is fine.
    [1, 1, "seat", "SEAT"],
    [1, 1, "seatNumber", "12A"],
    [0, 1, "assistance", "MAAS"],
  );
  expect(Object.keys(extrasErrors(choices, services)).sort()).toEqual([
    extraField(0, 1, "note"),
    extraField(1, 0, "seatNumber"),
  ]);
});

test("copying to all flights leaves seat numbers on their own flight", () => {
  const wish = choose([0, 0, "seat", "NSSW"], [0, 0, "meal", "VGML"]);
  expect(copyToAllFlights(wish, 0, 3)[0][2]).toEqual({ seat: "NSSW", meal: "VGML" });

  const numbered = choose(
    [0, 0, "seat", "SEAT"],
    [0, 0, "seatNumber", "12A"],
    [0, 0, "meal", "VGML"],
    [0, 1, "seat", "NSSW"],
  );
  const copied = copyToAllFlights(numbered, 0, 3)[0];
  expect(copied[0].seatNumber).toBe("12A");
  expect(copied[1]).toEqual({ seat: "NSSW", meal: "VGML" });
  expect(copied[2]).toEqual({ meal: "VGML" });
});

test("add-ons are priced from the catalogue in whole cents", () => {
  const addOns = [
    { addonId: 1, name: "Visa", unitPrice: 150 },
    { addonId: 2, name: "Insurance", unitPrice: 33.1 },
  ];
  const lines = addOnLines(addOns, { 1: 0, 2: 3, 9: 1 });
  expect(lines.map((l) => [l.addonId, l.quantity, l.amount])).toEqual([[2, 3, 99.3]]);
  expect(addOnsPayload(lines)).toEqual([{ addonId: 2, quantity: 3, unitPrice: 33.1 }]);
  expect(sumAmounts(1662.6, 99.3)).toBe(1761.9);
  expect(sumAmounts()).toBe(0);
  expect(addOnLines(undefined, {})).toEqual([]);
});
