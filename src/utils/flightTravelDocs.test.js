import {
  emptyTravelDocs,
  expiresWithinSixMonths,
  passportRequired,
  repeatedPassports,
  travelDocErrors,
  travelDocPayload,
  tripEndDate,
} from "./flightTravelDocs";

const seg = (from, to, departure, arrival) => ({
  departureCountryCode: from,
  arrivalCountryCode: to,
  departureDateTime: departure,
  arrivalDateTime: arrival,
});
const trip = (...segments) => ({ legs: segments.map((s) => ({ segments: [s] })) });

const india = { value: 1, label: "India", code: "IN" };
const uae = { value: 2, label: "United Arab Emirates", code: "AE" };
const complete = {
  ...emptyTravelDocs,
  firstName: "Test",
  lastName: "Traveller",
  nationality: india,
  passportNumber: "Z 123-4567",
  passportIssuingCountry: india,
  passportExpiryDate: "2031-04-14",
};
const international = { required: true, tripEnd: "2026-12-28" };
const domestic = { required: false, tripEnd: "2026-12-28" };

describe("when a passport is needed", () => {
  it("is asked for when the trip touches more than one country", () => {
    expect(passportRequired(trip(seg("AE", "IN")))).toBe(true);
    expect(passportRequired(trip(seg("IN", "IN"), seg("IN", "AE")))).toBe(true);
    expect(passportRequired(trip(seg("IN", "IN"), seg("IN", "IN")))).toBe(false);
  });

  it("is asked for when an airport's country is not known", () => {
    expect(passportRequired(trip(seg("IN", null)))).toBe(true);
    expect(passportRequired(null)).toBe(false);
  });
});

describe("travel document errors", () => {
  it("accepts complete details", () => {
    expect(travelDocErrors(complete, international)).toEqual({});
  });

  it("asks for all four passport fields on an international trip", () => {
    expect(Object.keys(travelDocErrors(emptyTravelDocs, international)).sort()).toEqual([
      "nationality",
      "passportExpiryDate",
      "passportIssuingCountry",
      "passportNumber",
    ]);
  });

  it("leaves a domestic trip alone until a passport is started", () => {
    expect(travelDocErrors({ ...emptyTravelDocs, nationality: india }, domestic)).toEqual({});
    expect(travelDocErrors({ ...emptyTravelDocs, passportNumber: "Z1234567" }, domestic)).toHaveProperty(
      "passportExpiryDate"
    );
  });

  it("refuses a passport that expires during the trip", () => {
    const errors = travelDocErrors({ ...complete, passportExpiryDate: "2026-12-27" }, international);
    expect(errors.passportExpiryDate).toBe("Expires before the trip ends");
    expect(travelDocErrors({ ...complete, passportExpiryDate: "2026-12-28" }, international)).toEqual({});
  });

  it("wants names the airline can read", () => {
    expect(travelDocErrors({ ...complete, firstName: "José" }, international)).toEqual({});
    expect(travelDocErrors({ ...complete, firstName: "محمد" }, international)).toHaveProperty("firstName");
  });

  it("needs both halves of a frequent flyer number", () => {
    expect(travelDocErrors({ ...complete, frequentFlyerNumber: "12345678" }, domestic)).toHaveProperty(
      "frequentFlyerAirline"
    );
    expect(travelDocErrors({ ...complete, frequentFlyerAirline: "EK" }, domestic)).toHaveProperty(
      "frequentFlyerNumber"
    );
  });
});

it("finds a passport entered twice, however it was typed", () => {
  const other = { ...complete, passportNumber: "z1234567" };
  expect(repeatedPassports([complete, other, emptyTravelDocs, emptyTravelDocs])).toEqual([1]);
  expect(repeatedPassports([complete, { ...other, passportIssuingCountry: uae }])).toEqual([]);
});

it("takes the last arrival as the end of the trip", () => {
  const rec = trip(
    seg("AE", "IN", "2026-12-20T16:00:00", "2026-12-21T06:15:00"),
    seg("IN", "AE", "2026-12-27T22:00:00", "2026-12-28T00:20:00")
  );
  expect(tripEndDate(rec)).toBe("2026-12-28");
  expect(tripEndDate(null)).toBe("");
});

it("warns only when less than six months are left after the trip", () => {
  expect(expiresWithinSixMonths("2027-06-27", "2026-12-28")).toBe(true);
  expect(expiresWithinSixMonths("2027-06-28", "2026-12-28")).toBe(false);
  expect(expiresWithinSixMonths("", "2026-12-28")).toBe(false);
});

it("sends codes and plain numbers", () => {
  expect(
    travelDocPayload({ ...complete, frequentFlyerAirline: "ek", frequentFlyerNumber: "123 456 789" })
  ).toEqual({
    nationality: "IN",
    passportNumber: "Z1234567",
    passportIssuingCountry: "IN",
    passportExpiryDate: "2031-04-14",
    frequentFlyerAirline: "EK",
    frequentFlyerNumber: "123456789",
  });
  expect(Object.values(travelDocPayload(emptyTravelDocs)).every((v) => v === null)).toBe(true);
});
