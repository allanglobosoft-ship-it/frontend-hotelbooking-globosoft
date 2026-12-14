import React from "react";
import {
  REFUND_NON_REFUNDABLE,
  REFUND_PARTIAL,
  chargeNowText,
  labelOfRate,
  uaeToday,
} from "./refundLabel";

/**
 * Free-cancellation deadline shown on every room-list rate card.
 *
 * One helper for every supplier and for inhouse, because the three pills this
 * replaces (Atharva / Darina / GoGlobal) had drifted apart — different date
 * formats, different wording, and the Atharva one wasn't even red.
 *
 * Where the date comes from, in order:
 *   1. `rate.deadlineDate` — the supplier's own field. Only Atharva
 *      ("DD-MMM-YYYY"), Darina ("yyyy-MM-dd") and GoGlobal ("dd/MMM/yyyy")
 *      populate it; see RateOptionResponse.java.
 *   2. the earliest `cancellationPolicies[].fromDate` — the first charge band
 *      starts when free cancellation ends, so that date IS the cut-off. This
 *      is the only source for Jumeirah, IWTX, X3, RateHawk and inhouse, and
 *      it is where the backend already writes RateHawk's
 *      `free_cancellation_before` (RatehawkHotelRoomSearchService.java).
 *
 * Every date resolved here is pulled one day earlier than the supplier's own
 * cut-off — see SUPPLIER_DEADLINE_BUFFER_DAYS — so a cancellation is actioned
 * with a day in hand. RateHawk is the exception: its deadline comes from the
 * backend as an exact UAE time (`refundTerms.cutoffTime`, converted from
 * RateHawk's UTC+0, no buffer) and is shown and checked to the minute — see
 * "Exact deadlines" below. INHOUSE has the same treatment under
 * INHOUSE_DEADLINE_BUFFER_DAYS, and GRN under GRN_DEADLINE_BUFFER_DAYS in
 * components/grn/GrnPolicy.jsx, where it also keeps its own colour-coded,
 * IST-based pill rather than routing through this file.
 */

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MONTH_INDEX = MONTHS.reduce((acc, name, i) => {
  acc[name.toLowerCase()] = i;
  return acc;
}, {});

/**
 * Every supplier date shape this app sees, parsed explicitly.
 *
 * Deliberately not `new Date(str)` first: the engine reads "01-02-2026" as
 * 1 February in some formats and 2 January in others, and it rejects
 * "18/Nov/2026" outright. Guessing wrong on a cancellation cut-off is worse
 * than showing nothing, so each known shape is matched by pattern and the
 * engine is only a last resort.
 */
export const parseSupplierDate = (value) => {
  if (value == null) return null;
  const str = String(value).trim();
  if (!str) return null;

  // ISO `yyyy-MM-dd`, with or without a time component (Darina, policy rows).
  let m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);

  // `dd-MMM-yyyy` (Atharva) and `dd/MMM/yyyy` (GoGlobal).
  m = str.match(/^(\d{1,2})[-/]([A-Za-z]{3,})[-/](\d{4})$/);
  if (m) {
    const idx = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
    if (idx != null) return new Date(+m[3], idx, +m[1]);
  }

  // `dd-MM-yyyy` / `dd/MM/yyyy` — day-first, the convention across this app.
  m = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);

  // `dd MMM yyyy[, hh:mm AM/PM TZ]` — GRN's already-formatted
  // freeCancellationUntil, e.g. "08 Nov 2026, 11:59 PM IST". The engine
  // rejects it outright because of the trailing zone label, so match the
  // date part ourselves and ignore the rest.
  m = str.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})/);
  if (m) {
    const idx = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
    if (idx != null) return new Date(+m[3], idx, +m[1]);
  }

  const nat = new Date(str);
  return Number.isNaN(nat.getTime()) ? null : nat;
};

/**
 * ── Exact deadlines (RateHawk) ──────────────────────────────────────────
 *
 * RateHawk sends its free-cancellation deadline to the minute in UTC+0. The
 * backend converts it to the same instant on the UAE clock with no safety
 * buffer (RatehawkCancellationTime.java) and hands it over as
 * `refundTerms.cutoffTime` ("2026-12-20T04:00"). It is shown as
 * "20 Dec 2026, 04:00 AM (UAE)" and is past from that minute on. Every other
 * supplier's deadline is a day, free until 11:59 PM UAE.
 *
 * Exact times are held in a Date's local fields as UAE wall-clock values, the
 * same convention uaeToday() uses, so they compare with uaeNow() directly. An
 * exact deadline is never exactly midnight (the backend keeps UAE midnight as
 * 23:59 the day before), so a Date with a time of day is an exact one and a
 * Date at midnight is a day deadline.
 */

/** "2026-12-20T04:00[:00]" (UAE wall clock) → Date, or null without a time. */
export const parseExactUaeTime = (value) => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const m = String(value || "").trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})[T\s](\d{1,2}):(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
};

/** The UAE wall-clock time now, in a Date's local fields (like uaeToday). */
export const uaeNow = (now = new Date()) => {
  const parts = {};
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(now)
    .forEach((p) => {
      parts[p.type] = p.value;
    });
  return new Date(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
};

/** True for a resolved deadline Date that carries a time of day (RateHawk). */
export const isExactDeadline = (d) =>
  d instanceof Date && !Number.isNaN(d.getTime()) && (d.getHours() !== 0 || d.getMinutes() !== 0);

/** True from the minute after an exact UAE deadline. */
export const isExactDeadlinePassed = (value) => {
  const d = parseExactUaeTime(value);
  return d ? uaeNow() > d : false;
};

/**
 * Named after every exact (RateHawk) time. RateHawk's times are UTC+0 and are
 * shown converted, so the label says which clock they are on (certification,
 * "Cancellation policies"). Day deadlines keep DEADLINE_TIME_EOD.
 */
export const EXACT_TIME_ZONE_LABEL = "(UAE time, UTC+4)";

/** "04:00 AM" for an exact UAE time, or null without a time. */
const clockTime = (d) => {
  const t = parseExactUaeTime(d);
  if (!t) return null;
  const h = t.getHours();
  const hh = String(h % 12 === 0 ? 12 : h % 12).padStart(2, "0");
  const mm = String(t.getMinutes()).padStart(2, "0");
  return `${hh}:${mm} ${h < 12 ? "AM" : "PM"}`;
};

/** "04:00 AM (UAE time, UTC+4)" for an exact deadline. */
export const exactTimeLabel = (d) => {
  const t = clockTime(d);
  return t ? `${t} ${EXACT_TIME_ZONE_LABEL}` : DEADLINE_TIME_EOD;
};

/** A resolved deadline Date as text: exact → "20 Dec 2026, 04:00 AM (UAE)", day → "…, 11:59 PM (UAE)". */
export const formatResolvedDeadline = (d) => {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  const day = `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return `${day}, ${isExactDeadline(d) ? exactTimeLabel(d) : DEADLINE_TIME_EOD}`;
};

/** "1st", "2nd", "3rd", "4th" … "11th", "12th", "13th" … "21st", "22nd", "31st". */
const ordinalDay = (n) => {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
};

/**
 * When cancellation charges begin, for a resolved deadline Date. Used by the
 * "Hotel Policies & Terms" popup on every hotel booking page so it reads the
 * same deadline the page itself shows.
 *
 * A day deadline is free until 11:59 PM UAE on that day, so charges begin the
 * NEXT day: deadline 8 Jun 2027 → "9th Jun 2027". An exact (RateHawk)
 * deadline is the moment charges begin (passed from that minute), so it keeps
 * its own day and time: "20th Dec 2026, 04:00 AM (UAE)". Null without a
 * valid Date.
 */
export const chargesFromText = (deadline) => {
  const d = chargesFromDate(deadline);
  if (!d) return null;
  const day = `${ordinalDay(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return isExactDeadline(deadline) ? `${day}, ${exactTimeLabel(deadline)}` : day;
};

/**
 * When cancellation charges begin, as a Date: the day after a day deadline
 * (at midnight), or an exact (RateHawk) deadline itself. Null without a
 * valid Date.
 */
export const chargesFromDate = (deadline) => {
  if (!(deadline instanceof Date) || Number.isNaN(deadline.getTime())) return null;
  const d = new Date(deadline);
  if (!isExactDeadline(deadline)) {
    d.setDate(d.getDate() + 1);
    d.setHours(0, 0, 0, 0);
  }
  return d;
};

/** "From 9th Jun 2027, cancellation charges will be applied", or null without a deadline. */
export const chargesFromLine = (deadline) => {
  const when = chargesFromText(deadline);
  return when ? `From ${when}, cancellation charges will be applied` : null;
};

const pad2 = (n) => String(n).padStart(2, "0");

/**
 * Every shape a supplier writes a day in, inside its policy text or its
 * fromDate: Darina / ISO fromDates "2027-06-06[T00:00:00]", Atharva V2 and GRN
 * "06 Jun 2027", the IWTX / X3 text generator "Jun 06, 2027", and the
 * day-first forms Atharva and GoGlobal may send raw. Zero-padded shapes come
 * before unpadded ones so "06 Jun 2027" is never read as "6 Jun 2027".
 */
const DAY_SHAPES = [
  (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
  (d) => `${pad2(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
  (d) => `${MONTHS[d.getMonth()]} ${pad2(d.getDate())}, ${d.getFullYear()}`,
  (d) => `${pad2(d.getDate())}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`,
  (d) => `${pad2(d.getDate())}/${MONTHS[d.getMonth()]}/${d.getFullYear()}`,
  (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`,
  (d) => `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}`,
  (d) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
  (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`,
  (d) => `${d.getDate()}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`,
  (d) => `${d.getDate()}/${MONTHS[d.getMonth()]}/${d.getFullYear()}`,
  (d) => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`,
  (d) => `${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`,
];

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `str` with its FIRST mention of the day `fromDay` rewritten as `toDay`, in
 * the same shape it was written in (and upper case when it was). Null when
 * `fromDay` is not mentioned in any known shape.
 */
const replaceDayInText = (str, fromDay, toDay) => {
  const s = String(str ?? "");
  for (const shape of DAY_SHAPES) {
    const m = s.match(new RegExp(`(^|[^0-9])(${escapeRegExp(shape(fromDay))})(?![0-9])`, "i"));
    if (m) {
      const written = shape(toDay);
      const out = /[a-z]/i.test(m[2]) && m[2] === m[2].toUpperCase() ? written.toUpperCase() : written;
      const at = m.index + m[1].length;
      return s.slice(0, at) + out + s.slice(at + m[2].length);
    }
  }
  return null;
};

/** The policy row moved to start on `toDay`, or null when its dates can't all be rewritten. */
const moveRowStart = (row, fromDay, toDay) => {
  const fromDate = replaceDayInText(row.fromDate, fromDay, toDay);
  if (fromDate == null) return null;
  const text = row.policyText;
  if (text == null || String(text).trim() === "") return { ...row, fromDate };
  const policyText = replaceDayInText(text, fromDay, toDay);
  if (policyText != null) return { ...row, fromDate, policyText };
  // The text names a year but not this day in any known shape: rewriting only
  // fromDate would leave the row's text and "Valid" line disagreeing.
  if (/(^|[^0-9])(19|20)\d{2}(?![0-9])/.test(String(text))) return null;
  return { ...row, fromDate };
};

/**
 * Policy rows as the booking pages' "Hotel Policies & Terms" popup shows them:
 * the first cancellation-charge band starts on the day charges begin
 * (chargesFromDate of the page's `deadline`) instead of the supplier's own
 * later day — "From 06 Jun 2027 to 15 Jun 2027: …" becomes "From 05 Jun 2027
 * to 15 Jun 2027: …" under "From 5th Jun 2027, cancellation charges will be
 * applied". Only the start day moves, in the row's text and fromDate alike;
 * the end, the charge and later bands stay as the supplier sent them.
 *
 * A charge band is a row with a value above zero that is not an amendment
 * row (Atharva lists those too). Every band starting on the earliest day
 * moves. Rows stay as sent when the first band already starts on or before
 * that day, when the deadline is an exact RateHawk time (no safety day, so
 * its bands already start at the deadline), or when a row's dates can't all
 * be rewritten.
 */
export const alignFirstChargeBand = (rows, deadline) => {
  const list = Array.isArray(rows) ? rows : [];
  if (isExactDeadline(deadline)) return list;
  const target = chargesFromDate(deadline);
  if (!target) return list;
  const isCharge = (r) => Number(r?.value) > 0 && !/amendment/i.test(String(r?.policyText ?? ""));
  const startDay = (r) => {
    const d = parseSupplierDate(r?.fromDate);
    if (!d || Number.isNaN(d.getTime())) return null;
    d.setHours(0, 0, 0, 0);
    return d;
  };
  let first = null;
  list.forEach((r) => {
    const d = isCharge(r) ? startDay(r) : null;
    if (d && (!first || d < first)) first = d;
  });
  if (!first || first <= target) return list;
  return list.map((r) => {
    const d = isCharge(r) ? startDay(r) : null;
    if (!d || d.getTime() !== first.getTime()) return r;
    return moveRowStart(r, first, target) || r;
  });
};

/** "13 Jun 2027, 04:00 AM" for an exact UAE time ("2027-06-13T04:00:00"), or null. */
const exactDayAndTime = (value) => {
  const d = parseExactUaeTime(value);
  return d ? `${pad2(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${clockTime(d)}` : null;
};

/**
 * One RateHawk cancellation row as the policy pop-ups show it. A charge row
 * is worded again from its own fields, with the amount in the display
 * currency (`formatPrice`, e.g. "USD 91.00") and its exact UAE times named
 * "(UAE time, UTC+4)" — the same sentence the server writes in AED
 * (RatehawkPolicyRows), which is what the booking saves. A free row, or a row
 * whose times can't be read, keeps the server's words.
 */
export const ratehawkPolicyLine = (row, formatPrice) => {
  const text = String(row?.policyText ?? "").trim();
  const charge = Number(row?.value);
  if (!(charge > 0) || typeof formatPrice !== "function") return text;
  const from = row?.fromDate ? exactDayAndTime(row.fromDate) : null;
  const to = row?.toDate ? exactDayAndTime(row.toDate) : null;
  if ((row?.fromDate && !from) || (row?.toDate && !to)) return text;
  const what = `Cancellation charge: ${formatPrice(charge)}`;
  if (from && to) return `${what} if cancelled between ${from} and ${to} ${EXACT_TIME_ZONE_LABEL}.`;
  if (from) return `${what} if cancelled from ${from} ${EXACT_TIME_ZONE_LABEL} onwards.`;
  if (to) return `${what} if cancelled before ${to} ${EXACT_TIME_ZONE_LABEL}.`;
  return `${what} if cancelled at any time after booking.`;
};

/** Passed? Exact deadlines by the minute, day deadlines by the UAE day. */
export const isResolvedDeadlinePassed = (d) =>
  isExactDeadline(d) ? isExactDeadlinePassed(d) : isDeadlinePassed(d);

/** A saved booking's deadline is exact when it is RateHawk's and has a time (older RateHawk bookings were saved at 00:00). */
export const isExactBookingDeadline = (apiId, deadlineDate) =>
  String(apiId || "").trim().toUpperCase() === "RATEHAWK" && !isMidnightOrDateOnly(deadlineDate);

/**
 * The deadline DAY a package booking saves for a hotel rate. Packages judge
 * their deadline by the day (free until 11:59 PM UAE), so a rate with an
 * exact RateHawk time saves the day before it — the same day as before exact
 * times existed — and can never promise more than RateHawk gives. Other rates
 * save their cutoff unchanged.
 */
export const packageCutoffDay = (refundTerms) => {
  const cutoff = refundTerms?.cutoff;
  if (!cutoff) return null;
  if (!refundTerms?.cutoffTime) return cutoff;
  const d = parseSupplierDate(cutoff);
  if (!d) return cutoff;
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** One display format for every supplier: "18 Nov 2026". */
export const formatDeadlineDay = (value) => {
  const d = parseSupplierDate(value);
  if (!d || Number.isNaN(d.getTime())) return null;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/**
 * Suppliers disagree on how they say "no": true / "true" / "Y" / "yes" / 1.
 * Mirrors isNonRefundableRate in RoomList.jsx.
 */
export const isNonRefundable = (value) => {
  const v = String(value).trim().toLowerCase();
  return v === "true" || v === "y" || v === "yes" || v === "1";
};

/**
 * The cut-off for a rate, as a `Date`, or null when there isn't one.
 * `fallbackPolicies` covers suppliers that hang the policy list off the hotel
 * rather than the rate.
 */
/**
 * True when a supplier date carries no meaningful time — either no time part
 * at all, or exactly midnight.
 *
 * The time is read from the position after the date, NOT by searching for
 * "00:00" anywhere: "2026-11-08T21:00:00Z" contains "00:00" inside its
 * seconds and would otherwise be misread as midnight.
 */
const isMidnightOrDateOnly = (value) => {
  const m = String(value || "").match(/[T\s](\d{1,2}):(\d{2})/);
  if (!m) return true; // date-only
  return Number(m[1]) === 0 && Number(m[2]) === 0;
};

/**
 * Safety buffer, in days, pulled off an API supplier's stated cut-off.
 *
 * Same intent as the inhouse buffer: cancel with a day in hand rather than on
 * the last possible date, leaving margin for timezone differences, a
 * late-in-the-day request and the supplier's own processing.
 *
 * Applies to every API supplier — Atharva, Darina, GoGlobal, Jumeirah, IWTX,
 * X3, RateHawk — on /api-room-list and /api-booking-page-hotels, and to the
 * deadlineDate those bookings persist.
 *
 * GRN is buffered by the same one day, but through its own constant
 * GRN_DEADLINE_BUFFER_DAYS in components/grn/GrnPolicy.jsx: its cut-off
 * arrives as a formatted IST string rather than a Date, so the shift is
 * applied to that string's date portion. Keep the two values equal.
 *
 * INHOUSE has its own INHOUSE_DEADLINE_BUFFER_DAYS below. Three constants
 * rather than one because inhouse policy, supplier policy and GRN's
 * string-shaped cut-off are separate concerns that could each change alone.
 */
export const SUPPLIER_DEADLINE_BUFFER_DAYS = 1;

/** Pull a resolved supplier cut-off earlier by the buffer, at local midnight. */
const applySupplierBuffer = (date) => {
  if (!date) return date;
  const buffered = new Date(date);
  buffered.setDate(buffered.getDate() - SUPPLIER_DEADLINE_BUFFER_DAYS);
  return buffered;
};

/**
 * Same as resolveDeadlineDate but also reports WHICH field the answer came
 * from and its raw value. The pill puts this in its tooltip: when two screens
 * disagree, hovering each one says immediately whether they read different
 * fields or the same field with different data, instead of it being guesswork.
 */
export const resolveDeadlineInfo = (rate, fallbackPolicies) => {
  if (!rate) return null;

  // 0. The backend's own answer (RefundRule.java), already with its safety day.
  //    A rate the rule has judged has no other date to look for: no cutoff means
  //    no free window. RateHawk's comes as an exact UAE time, no buffer.
  if (rate.refundTerms?.label) {
    const exact = rate.refundTerms.cutoff ? parseExactUaeTime(rate.refundTerms.cutoffTime) : null;
    if (exact) {
      return { date: exact, exact: true, source: "refund terms (exact UAE time)", raw: rate.refundTerms.cutoffTime };
    }
    const cutoff = parseSupplierDate(rate.refundTerms.cutoff);
    return cutoff
      ? { date: cutoff, source: "refund terms", raw: rate.refundTerms.cutoff }
      : null;
  }

  // 1. GRN states the end of the free window outright — the most direct
  //    answer any supplier gives, so it wins.
  //
  //    GRN normally renders through its own IST-aware pill in
  //    components/grn/GrnPolicy.jsx (which applies GRN_DEADLINE_BUFFER_DAYS to
  //    the string form), so this branch is a fallback for any caller that
  //    hands a GRN rate to the shared pill. Buffered to the same day so the
  //    two can never disagree.
  const grn = parseSupplierDate(rate.freeCancellationUntil);
  if (grn) {
    return {
      date: applySupplierBuffer(grn),
      source: `freeCancellationUntil − ${SUPPLIER_DEADLINE_BUFFER_DAYS} day buffer`,
      raw: rate.freeCancellationUntil,
    };
  }

  // 2. Atharva / Darina / GoGlobal `deadlineDate`. Darina's is the free (0%)
  //    band's toDate — see extractFreeCancellationDeadline in
  //    DarinaHotelRoomSearchService — i.e. already the LAST FREE DAY.
  const own = parseSupplierDate(rate.deadlineDate);
  if (own) {
    return {
      date: applySupplierBuffer(own),
      source: `deadlineDate − ${SUPPLIER_DEADLINE_BUFFER_DAYS} day buffer`,
      raw: rate.deadlineDate,
    };
  }

  // 3. Cancellation-policy rows. `cancellationPolicy` (singular) is the key
  //    mapRateForPayload hands to the booking page; `cancellationPolicies` is
  //    what the room list carries. Accept both so one rate resolves the same
  //    on either screen.
  //
  //    `fallbackPolicies` is a last resort and callers should normally NOT
  //    pass it: the room list used to hand in the HOTEL-level policy list,
  //    which the booking page has no access to, so the two screens resolved
  //    from different data for any rate without its own rows.
  const policies = Array.isArray(rate.cancellationPolicies)
    ? rate.cancellationPolicies
    : Array.isArray(rate.cancellationPolicy)
      ? rate.cancellationPolicy
      : Array.isArray(fallbackPolicies)
        ? fallbackPolicies
        : [];

  let earliest = null;
  let earliestRaw = null;
  policies.forEach((p) => {
    const d = parseSupplierDate(p?.fromDate);
    if (d && (!earliest || d < earliest)) {
      earliest = d;
      earliestRaw = p?.fromDate;
    }
  });
  if (!earliest) return null;

  // A band that starts at 00:00 on day D means charges begin the instant D
  // starts — so the last moment you can cancel free is the END of D−1, which
  // is what this pill's "11:59 PM" label states. Without this the card
  // promises a free day that the supplier already charges for: the room list
  // read 9 Nov where the booking page (using Darina's own free-band toDate)
  // read 8 Nov, for one and the same policy.
  //
  // When the band start carries a real time (RateHawk writes
  // free_cancellation_before straight into fromDate) that instant IS the
  // cut-off, so it is left alone.
  if (isMidnightOrDateOnly(earliestRaw)) {
    const adjusted = new Date(earliest);
    adjusted.setDate(adjusted.getDate() - 1);
    return {
      date: applySupplierBuffer(adjusted),
      source: `policy fromDate − 1 day − ${SUPPLIER_DEADLINE_BUFFER_DAYS} day buffer`,
      raw: earliestRaw,
    };
  }
  return {
    date: applySupplierBuffer(earliest),
    source: `policy fromDate − ${SUPPLIER_DEADLINE_BUFFER_DAYS} day buffer`,
    raw: earliestRaw,
  };
};

export const resolveDeadlineDate = (rate, fallbackPolicies) =>
  resolveDeadlineInfo(rate, fallbackPolicies)?.date || null;

/**
 * True when the given free-cancellation cut-off is a day in the past.
 *
 * Compared at DAY granularity in UAE time: today in the UAE against the
 * deadline's date. So a deadline whose day IS today is still valid — the label
 * ("11:59 PM (UAE)") promises the whole of that day, and the refund check on the
 * server uses the same day. Only from the next UAE day does this return true.
 *
 * Accepts anything parseSupplierDate does (Date, ISO string, "dd-MMM-yyyy",
 * "dd/MMM/yyyy", "dd-MM-yyyy", GRN's "dd MMM yyyy, hh:mm AM/PM IST"), so the
 * inhouse Date, the API-supplier resolved Date and GRN's raw string all pass
 * through the same helper. Returns false when nothing parseable is given
 * (missing deadline never gates a booking on its own).
 */
export const isDeadlinePassed = (value) => {
  const d = value instanceof Date ? value : parseSupplierDate(value);
  if (!d || Number.isNaN(d.getTime())) return false;
  const dead = new Date(d);
  dead.setHours(0, 0, 0, 0);
  return uaeToday() > dead;
};

/**
 * Static cut-off times. Suppliers send a date with no time, so the hour is
 * stamped on rather than derived.
 *
 * The deadline day stays free until 11:59 PM UAE on every hotel screen, and
 * the refund check follows the same day.
 */
export const DEADLINE_TIME_EOD = "11:59 PM (UAE)";

/**
 * Safety buffer, in days, applied to the INHOUSE deadline only.
 *
 * The hotel's policy says when the hotel starts charging; this pulls our
 * cut-off one day earlier so the booking is cancelled with a day in hand
 * rather than on the last possible date. Without it, a cancellation actioned
 * on the deadline date itself leaves no margin for timezone differences,
 * a late-in-the-day request, or the hotel's own processing.
 *
 * Applies ONLY to inhouse. Supplier rates (GRN / Atharva / Darina / GoGlobal
 * / RateHawk …) keep their supplier-stated date untouched — we cannot move a
 * cut-off the supplier will enforce on their own schedule.
 *
 * MUST stay in step with INHOUSE_DEADLINE_BUFFER_DAYS in
 * InhouseHotelBookingService.java, which applies the same subtraction when it
 * stores deadline_date on the booking. If these two disagree, the room list
 * and booking page promise one date while the saved booking (and therefore
 * the Booking List, voucher and auto-cancel job) uses another.
 */
export const INHOUSE_DEADLINE_BUFFER_DAYS = 1;

/**
 * Inhouse (apiId 1) free-cancellation deadline:
 * `checkInDate − maxNights − INHOUSE_DEADLINE_BUFFER_DAYS`, at local midnight.
 *
 * maxNights is `MAX(noOfNights)` across the hotel's live cancellation-policy
 * rows — the ones edited at /hotel-actions/{hotelId}/hotel-policy. So a hotel
 * whose policy reads "100% fee if cancelled less than 2 days prior to arrival"
 * with a 17 Sep check-in resolves to 15 Sep by policy, and 14 Sep once the
 * buffer is applied.
 *
 * The backend applies the identical rule when storing the booking
 * (InhouseHotelBookingService), and HotelBookingPage calls THIS function
 * rather than repeating the arithmetic, so room list, booking page, Booking
 * List and voucher all show one date.
 *
 * Deliberately NOT the earliest cancellation-policy fromDate: those are
 * derived display rows, and for inhouse they do not reproduce this value.
 */
export const resolveInhouseDeadline = (checkInDate, maxCancellationNights) => {
  if (maxCancellationNights == null) return null;
  const cin = parseSupplierDate(checkInDate);
  if (!cin) return null;
  const deadline = new Date(cin);
  deadline.setDate(
    deadline.getDate()
      - Number(maxCancellationNights || 0)
      - INHOUSE_DEADLINE_BUFFER_DAYS,
  );
  deadline.setHours(0, 0, 0, 0);
  return deadline;
};

/**
 * Red deadline line for a room-list rate card.
 *
 * Pass `deadline` to render an already-resolved cut-off (inhouse does this,
 * because its deadline comes from the hotel's policy rather than the rate);
 * otherwise it is resolved from the rate as described above.
 *
 * Says what the label means today: the last free date, what cancelling now
 * costs, or that the rate can't be cancelled free.
 */
export const RateDeadlinePill = ({
  rate,
  fallbackPolicies,
  deadline: deadlineOverride,
  timeLabel = DEADLINE_TIME_EOD,
}) => {
  const label = labelOfRate(rate);
  const judged = Boolean(rate?.refundTerms?.label);

  // Costs part of the booking today.
  if (judged && label === REFUND_PARTIAL) {
    return (
      <span className="fw-semibold" style={{ color: "#997404" }}>
        {chargeNowText(rate) || "Cancellation charges apply"}
      </span>
    );
  }

  // The rule found no charge at all, so there is no date to reach.
  if (judged && label !== REFUND_NON_REFUNDABLE && !rate?.refundTerms?.cutoff) {
    return (
      <span className="fw-semibold" style={{ color: "#146c43" }}>
        Free cancellation
      </span>
    );
  }

  // A rate that had a free window and lost it says when it closed.
  const passedCutoff =
    judged && label === REFUND_NON_REFUNDABLE
      ? (rate?.refundTerms?.cutoff && parseExactUaeTime(rate?.refundTerms?.cutoffTime))
        || parseSupplierDate(rate?.refundTerms?.cutoff)
      : null;

  const info = passedCutoff
    ? { date: passedCutoff, source: "refund terms", raw: rate.refundTerms.cutoffTime || rate.refundTerms.cutoff }
    : label === REFUND_NON_REFUNDABLE
      ? null
      : deadlineOverride && !judged
        ? { date: deadlineOverride, source: "hotel policy", raw: "" }
        : resolveDeadlineInfo(rate, fallbackPolicies);

  if (!info?.date) {
    return (
      <span className="text-danger fw-semibold" title="This rate cannot be cancelled free of charge">
        Non Refundable — no free cancellation
      </span>
    );
  }

  const { date, source, raw } = info;
  const dateText = `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  // RateHawk: its exact UAE time, checked to the minute. Others: the day.
  const exact = isExactDeadline(date);
  const timeText = exact ? exactTimeLabel(date) : timeLabel;

  // Deadline day is already in the past: what the supplier called "flexible"
  // no longer buys the operator a free cancellation. Show the same red styling
  // as the no-free-cancellation case, but a distinct message so the operator
  // sees WHY (time, not the supplier's own rate choice) and the tooltip still
  // carries the original date + source for triage.
  if (exact ? isExactDeadlinePassed(date) : isDeadlinePassed(date)) {
    return (
      <span
        className="text-danger fw-semibold"
        title={`Free-cancellation window closed on ${dateText}, ${timeText} — read from ${source}${raw ? `: ${raw}` : ""}`}
      >
        Free-cancellation window has passed ({dateText}{exact ? `, ${timeText}` : ""})
      </span>
    );
  }

  return (
    <span
      className="text-danger fw-semibold"
      title={`Cancel before this date/time to avoid charges — read from ${source}${raw ? `: ${raw}` : ""}`}
    >
      Deadline Date: {dateText}, {timeText}
    </span>
  );
};

export default RateDeadlinePill;
