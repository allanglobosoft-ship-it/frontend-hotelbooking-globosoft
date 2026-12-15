import {
  REFUND_FILTER_OPTIONS,
  airportChanges,
  checkedBaggageText,
  journeyLegs,
  legDuration,
  minutesText,
  refundInfo,
  refundStatusOf,
  tripTypeOf,
} from "./flightDisplay";

const seg = (from, to, departure, arrival, extra = {}) => ({
  departureAirportCode: from,
  arrivalAirportCode: to,
  departureDateTime: departure,
  arrivalDateTime: arrival,
  marketingCarrier: "RJ",
  flightNumber: "613",
  ...extra,
});

// Dubai to Mumbai through Amman: 12h 45m in the air and on the ground, while
// the two local clocks are 14h 15m apart.
const outbound = {
  from: "DXB",
  to: "BOM",
  elapsedMinutes: 765,
  checkedBaggage: "25 kg",
  segments: [
    seg("DXB", "AMM", "2026-12-20T16:00:00", "2026-12-20T18:00:00"),
    seg("AMM", "BOM", "2026-12-20T20:30:00", "2026-12-21T06:15:00", { flightNumber: "188" }),
  ],
};
const inbound = {
  from: "BOM",
  to: "DXB",
  elapsedMinutes: 1070,
  checkedBaggage: "25 kg",
  segments: [seg("BOM", "DXB", "2026-12-27T08:00:00", "2026-12-28T00:20:00")],
};

describe("refund status", () => {
  it("never calls a fare refundable unless the reply says so", () => {
    expect(refundStatusOf({})).toBe("CHECK_RULES");
    expect(refundStatusOf(null)).toBe("CHECK_RULES");
    expect(refundStatusOf({ refundable: true })).toBe("CHECK_RULES");
    expect(refundInfo({ refundStatus: "SOMETHING_NEW" }).label).toBe("Check fare rules");
  });

  it("keeps the in-between cases apart from refundable and non-refundable", () => {
    expect(refundInfo({ refundStatus: "PENALTY_APPLIES" }).label).toBe("Penalty applies");
    expect(refundInfo({ refundStatus: "NON_REFUNDABLE_AFTER_DEPARTURE" }).variant).toBe("warning");
    expect(refundInfo({ refundStatus: "NON_REFUNDABLE" }).variant).toBe("danger");
    expect(REFUND_FILTER_OPTIONS).toHaveLength(5);
  });
});

describe("travel time", () => {
  it("uses Amadeus's elapsed time, not the gap between two local clocks", () => {
    expect(legDuration(outbound)).toBe("12h 45m");
    expect(minutesText(1070)).toBe("17h 50m");
  });

  it("is unknown when Amadeus gives none", () => {
    expect(legDuration({ segments: outbound.segments })).toBeNull();
    expect(minutesText(undefined)).toBeNull();
  });
});

describe("connections", () => {
  it("finds a connection that changes airport", () => {
    const leg = {
      segments: [
        seg("BOG", "GRU", "2026-12-20T10:00:00", "2026-12-20T18:00:00"),
        seg("CGH", "SDU", "2026-12-21T07:00:00", "2026-12-21T08:00:00"),
      ],
    };
    expect(airportChanges(leg)).toEqual([{ index: 0, from: "GRU", to: "CGH" }]);
  });

  it("is quiet when the traveller stays at one airport", () => {
    expect(airportChanges(outbound)).toEqual([]);
    expect(airportChanges(null)).toEqual([]);
  });
});

describe("checked baggage", () => {
  it("shows one value when every direction is the same", () => {
    expect(checkedBaggageText({ legs: [outbound, inbound] })).toBe("25 kg");
  });

  it("shows each direction when they differ", () => {
    expect(
      checkedBaggageText({ legs: [outbound, { ...inbound, checkedBaggage: "No checked bag" }] }),
    ).toBe("DXB to BOM: 25 kg, BOM to DXB: No checked bag");
  });

  it("is null when Amadeus is silent", () => {
    expect(checkedBaggageText({ legs: [{ ...outbound, checkedBaggage: null }] })).toBeNull();
  });
});

describe("trip", () => {
  it("keeps the two directions of a return apart", () => {
    const legs = journeyLegs({ legs: [outbound, inbound] });
    expect(legs).toHaveLength(2);
    expect(legs[0]).toMatchObject({
      fromCode: "DXB",
      toCode: "BOM",
      duration: "12h 45m",
      stopsLabel: "1 stop",
      flights: "RJ613, RJ188",
    });
    expect(legs[1]).toMatchObject({ fromCode: "BOM", toCode: "DXB", stopsLabel: "Non-stop" });
  });

  it("calls two legs a round trip only when they come back", () => {
    expect(tripTypeOf({ legs: [outbound] })).toBe("ONE_WAY");
    expect(tripTypeOf({ legs: [outbound, inbound] })).toBe("ROUND_TRIP");
    const onward = { ...inbound, to: "DEL", segments: [seg("BOM", "DEL", "x", "y")] };
    expect(tripTypeOf({ legs: [outbound, onward] })).toBe("MULTI_CITY");
  });

  it("counts another airport of the same city as coming back", () => {
    const out = { segments: [seg("LHR", "DXB", "x", "y", { departureCityName: "London" })] };
    const back = { segments: [seg("DXB", "LGW", "x", "y", { arrivalCityName: "London" })] };
    expect(tripTypeOf({ legs: [out, back] })).toBe("ROUND_TRIP");
  });
});
