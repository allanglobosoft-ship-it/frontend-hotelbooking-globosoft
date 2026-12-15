/**
 * Passport and frequent flyer rules of the flight booking page. The server
 * applies the same ones before it books (FlightTravelDocumentCheck.java).
 */

export const emptyTravelDocs = {
  nationality: null, // { value, label, code } from the country master
  passportNumber: "",
  passportIssuingCountry: null,
  passportExpiryDate: "",
  frequentFlyerAirline: "",
  frequentFlyerNumber: "",
};

const segmentsOf = (rec) => (rec?.legs || []).flatMap((leg) => leg?.segments || []);

/**
 * True when the trip touches more than one country. An airport whose country is
 * not known counts as abroad, so a traveller is never left without a passport
 * on the booking because our airport list has a gap.
 */
export const passportRequired = (rec) => {
  const countries = segmentsOf(rec).flatMap((s) => [s.departureCountryCode, s.arrivalCountryCode]);
  if (!countries.length) return false;
  return countries.some((c) => !c) || new Set(countries).size > 1;
};

/** Last day of travel as YYYY-MM-DD, or "" when it is not known. */
export const tripEndDate = (rec) =>
  segmentsOf(rec)
    .flatMap((s) => [s.departureDateTime, s.arrivalDateTime])
    .filter(Boolean)
    .map((t) => String(t).slice(0, 10))
    .sort()
    .pop() || "";

const compact = (value) => String(value || "").replace(/[\s-]/g, "").toUpperCase();

const isGiven = (p) =>
  !!(compact(p.passportNumber) || p.passportExpiryDate || p.passportIssuingCountry);

/** False for a name with no English letter in it, which no airline system can take. */
const isEnglishName = (name) =>
  !name?.trim() || /[A-Za-z]/.test(name.normalize("NFD").replace(/\p{M}/gu, ""));

/** What is wrong with one passenger's details, by field name. Empty when they can be sent. */
export const travelDocErrors = (p, { required, tripEnd }) => {
  const errs = {};
  if (required || isGiven(p)) {
    if (!p.nationality?.code) errs.nationality = "Required";
    if (!p.passportIssuingCountry?.code) errs.passportIssuingCountry = "Required";
    if (!compact(p.passportNumber)) errs.passportNumber = "Required";
    else if (!/^[A-Z0-9]{5,15}$/.test(compact(p.passportNumber))) {
      errs.passportNumber = "Use 5 to 15 letters and digits";
    }
    if (!p.passportExpiryDate) errs.passportExpiryDate = "Required";
    else if (tripEnd && p.passportExpiryDate < tripEnd) {
      errs.passportExpiryDate = "Expires before the trip ends";
    }
    ["firstName", "lastName"].forEach((key) => {
      if (!isEnglishName(p[key])) errs[key] = "Use English letters, as on the passport";
    });
  }
  const airline = compact(p.frequentFlyerAirline);
  const number = compact(p.frequentFlyerNumber);
  if (airline || number) {
    if (!/^[A-Z0-9]{2}$/.test(airline)) errs.frequentFlyerAirline = "Two-character code, e.g. EK";
    if (!/^[A-Z0-9]{4,25}$/.test(number)) errs.frequentFlyerNumber = "Use 4 to 25 letters and digits";
  }
  return errs;
};

/** Positions of passengers whose passport was already entered for someone before them. */
export const repeatedPassports = (passengers) => {
  const seen = new Set();
  return passengers.reduce((repeated, p, i) => {
    const number = compact(p.passportNumber);
    if (!number) return repeated;
    const key = `${p.passportIssuingCountry?.code || ""}/${number}`;
    if (seen.has(key)) repeated.push(i);
    seen.add(key);
    return repeated;
  }, []);
};

/** Many countries refuse entry with less than six months left. A hint: the rule depends on the country. */
export const expiresWithinSixMonths = (expiryDate, tripEnd) => {
  if (!expiryDate || !tripEnd || expiryDate < tripEnd) return false;
  const limit = new Date(`${tripEnd}T00:00:00Z`);
  limit.setUTCMonth(limit.getUTCMonth() + 6);
  return expiryDate < limit.toISOString().slice(0, 10);
};

/** The fields as the booking request names them. */
export const travelDocPayload = (p) => ({
  nationality: p.nationality?.code || null,
  passportNumber: compact(p.passportNumber) || null,
  passportIssuingCountry: p.passportIssuingCountry?.code || null,
  passportExpiryDate: p.passportExpiryDate || null,
  frequentFlyerAirline: compact(p.frequentFlyerAirline) || null,
  frequentFlyerNumber: compact(p.frequentFlyerNumber) || null,
});
