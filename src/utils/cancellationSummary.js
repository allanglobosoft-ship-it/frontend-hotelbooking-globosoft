import { REFUND_NON_REFUNDABLE, uaeToday } from "./refundLabel";

/**
 * A rate's cancellation terms in plain words (IWTX), for the room list's
 * "Cancellation Policies & Terms & Conditions" modal, the booking page's
 * "Hotel Policies & Terms" popup, and the policy lines saved on the booking.
 *
 * It describes `rate.refundTerms`, the terms the booking is really cancelled
 * under (RefundRule.java), not the supplier's raw rows. Those repeat the same
 * charge, start days after the deadline the card shows, and can even get cheaper
 * later, which is never what we charge.
 *
 * This file only words the terms. The days and percents are the backend's:
 * free up to `cutoff`, then the band in force, or the first band during the
 * safety day before any band has started (RefundRule.chargePercentOn).
 */

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** A charge this close to 100% is the full amount (RefundRule.FULL_CHARGE_FLOOR). */
const FULL_CHARGE_FLOOR = 99.5;

/** "2026-12-01[...]" as a local Date at midnight, or null. */
const dayOf = (value) => {
  const m = String(value ?? "").trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};

const addDays = (date, days) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

const dayText = (date) =>
  `${String(date.getDate()).padStart(2, "0")} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;

const sameDay = (a, b) => Boolean(a && b) && a.getTime() === b.getTime();

/** Two decimals, half up, as the refund rule rounds (2037.315 is stored as 2037.31499...). */
const round2 = (n) => Math.round(Number((n * 100).toFixed(6))) / 100;

const capped = (percent) => {
  const n = Number(percent);
  if (!Number.isFinite(n) || n >= FULL_CHARGE_FLOOR) return 100;
  return round2(Math.max(n, 0));
};

/** The charge bands, oldest first. A band without a date applies from the booking. */
const bandsOf = (terms) =>
  (Array.isArray(terms?.bands) ? terms.bands : [])
    .map((b) => ({ from: dayOf(b?.from), percent: capped(b?.percent) }))
    .sort((a, b) => (a.from?.getTime() ?? -Infinity) - (b.from?.getTime() ?? -Infinity));

/** The band in force on `day`, after the last free day. */
const bandOn = (bands, day) => {
  let active = bands[0] || null;
  bands.forEach((b) => {
    if (!b.from || b.from <= day) active = b;
  });
  return active;
};

/** The percent kept when cancelled on `day`: RefundRule.chargePercentOn. */
const chargeOn = (bands, cutoff, day) => {
  if (cutoff && day <= cutoff) return 0;
  return bandOn(bands, day)?.percent ?? 100;
};

const isNightsRow = (r) =>
  String(r?.percentOrAmount ?? "").toUpperCase() === "NIGHTS" && Number(r?.value) > 0;

/**
 * Number of nights a charge stands for, when the supplier charges by the night,
 * else null. The room list's percent is the average night. The price check's is
 * the real first nights (a 31 December can cost several times the average), so
 * there the row is found by the day its band starts on.
 */
const nightsFor = (band, rows, nights) => {
  if (!band || !(nights > 0)) return null;
  const average = (r) => round2((Number(r.value) * 100) / nights);
  const list = Array.isArray(rows) ? rows : [];
  const byPercent = list.find(
    (r) => isNightsRow(r) && Math.abs(average(r) - band.percent) < 0.011,
  );
  if (byPercent) return Number(byPercent.value);
  const sameStart = list.filter((r) => sameDay(dayOf(r?.fromDate), band.from));
  const byDay =
    sameStart.length > 0 && sameStart.every(isNightsRow)
      ? sameStart.find((r) => average(r) <= band.percent)
      : null;
  return byDay ? Number(byDay.value) : null;
};

/**
 * @param terms       rate.refundTerms
 * @param rows        rate.cancellationPolicies (only to say "1 night" instead of "25%")
 * @param price       the room's price (AED), or the prices of several rooms on the same terms
 * @param nights      nights of the stay
 * @param checkIn     check-in date, yyyy-MM-dd
 * @param formatPrice shows an amount in the page's currency
 * @param timeLabel   the hour a deadline day ends at
 * @param deadline    the booking's last free day (a Date), when it is not the rate's own cutoff
 * @param confirmed   these are the price check's terms, not the room list's
 * @param chargesLine booking page: "From 17th Dec 2026, cancellation charges will be applied"
 * @returns null without terms, else
 *   { tone: "success" | "warning" | "danger", title, text, note,
 *     periods: [{ when, charge, amount, free, now }], lines: [string] }
 *   `periods` is empty when one sentence says it all (non-refundable). `lines` are
 *   for saving: they stay true when read later, so nothing in them says "now", and
 *   they carry no price, so they can be printed on a guest's document.
 */
export const describeCancellation = ({
  terms,
  rows,
  price,
  nights,
  checkIn,
  formatPrice,
  timeLabel = "11:59 PM (UAE)",
  deadline = null,
  confirmed = false,
  chargesLine = "",
  today = uaeToday(),
}) => {
  if (!terms?.label) return null;
  const cutoff = deadline || dayOf(terms.cutoff);
  const bands = bandsOf(terms);
  const arrival = dayOf(checkIn);
  const prices = (Array.isArray(price) ? price : [price])
    .map(Number)
    .filter((p) => p > 0);
  const roomCount = Array.isArray(price) ? price.length : 1;
  const total = round2(prices.reduce((sum, p) => sum + p, 0));
  const money = (amount) =>
    total > 0 && formatPrice ? formatPrice(amount) : "";

  const chargeText = (band) => {
    const percent = band?.percent ?? 100;
    if (percent >= 100) return "Full amount";
    const n = nightsFor(band, rows, nights);
    if (n) return n === 1 ? "1 night" : `${n} nights`;
    return `${percent}% of the price`;
  };
  const amountText = (band) => {
    const percent = band?.percent ?? 100;
    if (percent >= 100) return money(total);
    // Room by room, as the refund is worked out.
    const amount = money(
      round2(prices.reduce((sum, p) => sum + round2((p * percent) / 100), 0)),
    );
    // The room list prices a night at the average; the price check has the real one.
    return amount && !confirmed && nightsFor(band, rows, nights) ? `about ${amount}` : amount;
  };

  const full = (lead) => {
    const amount = money(total);
    return {
      tone: "danger",
      title: "Non-refundable",
      text:
        `${lead}If you cancel, or the guest does not arrive (no-show), ` +
        `the full amount${amount ? ` of ${amount}` : ""} will be charged.`,
      note: "",
      periods: [],
      lines: ["Non-refundable. The full amount will be charged on cancellation or no-show."],
    };
  };

  if (terms.label === REFUND_NON_REFUNDABLE) {
    return full(
      dayOf(terms.cutoff)
        ? "Free cancellation is no longer available. "
        : `${roomCount > 1 ? "These rooms" : "This room"} cannot be cancelled free of charge. `,
    );
  }
  if (!cutoff && bands.length === 0) {
    return {
      tone: "success",
      title: "Free cancellation",
      text: "You can cancel this booking free of charge.",
      note: "",
      periods: [],
      lines: ["Free cancellation."],
    };
  }

  const percentNow = chargeOn(bands, cutoff, today);
  if (percentNow >= 100) return full("Free cancellation is no longer available. ");
  const free = percentNow === 0;

  // The days on which the charge can change, then the same charge in a row as one period.
  const starts = [
    cutoff ? addDays(cutoff, 1) : null,
    ...bands.map((b) => b.from).filter((d) => d && (!cutoff || d > cutoff)),
  ].filter(Boolean);
  if (!free && !starts.some((d) => d <= today)) starts.push(today);
  const charged = [];
  [...new Set(starts.map((d) => d.getTime()))]
    .sort((a, b) => a - b)
    .forEach((time) => {
      const start = new Date(time);
      const percent = chargeOn(bands, cutoff, start);
      const last = charged[charged.length - 1];
      if (last && last.percent === percent) return;
      if (last) last.end = addDays(start, -1);
      charged.push({ start, end: null, percent, band: bandOn(bands, start) });
    });

  const when = ({ start, end, now }) => {
    if (end) {
      if (now) return `From now until ${dayText(end)}`;
      return sameDay(start, end) ? `On ${dayText(start)}` : `${dayText(start)} to ${dayText(end)}`;
    }
    if (now) return "From now on, including no-show";
    return `From ${dayText(start)}${sameDay(start, arrival) ? " (check-in day)" : ""}, including no-show`;
  };

  const periods = [];
  const freeUntil = cutoff ? `${dayText(cutoff)}, ${timeLabel}` : "";
  if (free && freeUntil) {
    periods.push({
      when: `Until ${freeUntil}`,
      charge: "Free",
      amount: "",
      free: true,
      now: true,
    });
  }
  const lineWhen = ({ start, end }) => {
    const now = start <= today;
    if (end) {
      if (now) return `Until ${dayText(end)}`;
      return sameDay(start, end) ? `On ${dayText(start)}` : `From ${dayText(start)} to ${dayText(end)}`;
    }
    if (now) return "On cancellation or no-show";
    return `From ${dayText(start)}${sameDay(start, arrival) ? " (check-in day)" : ""}, including no-show`;
  };
  const lines = [
    free ? `Free cancellation${freeUntil ? ` until ${freeUntil}` : ""}.` : "No free cancellation.",
  ];
  charged
    .filter((p) => !p.end || p.end >= today)
    .forEach((p) => {
      const now = p.start <= today;
      const what = chargeText(p.band);
      lines.push(
        `${lineWhen(p)}: ${what === "Full amount" ? "the full amount" : what} will be charged.`,
      );
      periods.push({
        when: when({ ...p, now }),
        charge: chargeText(p.band),
        amount: amountText(p.band),
        free: false,
        now,
      });
    });

  const stay = nights > 0 ? `${nights} ${nights === 1 ? "night" : "nights"}` : "";
  const basis =
    roomCount > 1
      ? `Based on the total price of ${money(total)} for ${roomCount} rooms${stay ? ` and ${stay}` : ""}.`
      : `Based on this room's price of ${money(total)}${stay ? ` for ${stay}` : ""}.`;
  const note = [
    total > 0 ? basis : "",
    confirmed ? "" : "The final charges are confirmed before you book.",
  ]
    .filter(Boolean)
    .join(" ");

  if (free) {
    return {
      tone: "success",
      title: freeUntil ? `Free cancellation until ${freeUntil}` : "Free cancellation",
      text: chargesLine
        ? `${chargesLine}:`
        : "Cancel by then and nothing is charged. After that, these charges apply:",
      note,
      periods,
      lines,
    };
  }
  // One charge from now to the end of the stay: the sentence says it all.
  const single = periods.length === 1;
  const current = charged.filter((p) => p.start <= today).pop()?.band;
  const amount = amountText(current);
  return {
    tone: "warning",
    title: "Cancellation charges apply",
    text:
      `Free cancellation is no longer available. If you cancel${single ? ", or the guest does not arrive (no-show)," : " now,"} ` +
      `${chargeText(current)}${amount ? ` (${amount})` : ""} will be charged.`,
    note,
    periods: single ? [] : periods,
    lines,
  };
};

const isFlagged = (value) => ["true", "y", "yes", "1"].includes(String(value).trim().toLowerCase());

/**
 * The same for a whole booking: its rooms, as the price check returned them.
 *
 * A booking has ONE last free day, the earliest room's (`deadline`), and every
 * room is charged from the day after it, so each is described from there. A
 * non-refundable room is charged in full whatever the day. Rooms on the same
 * terms are described together, others one by one.
 *
 * @param rates    the selected rates, each with refundTerms, cancellationPolicy, rate, nonRefundable
 * @param deadline the booking's last free day (a Date), or null
 * @returns [{ title, summary }], or null when a rate has no terms to describe
 */
export const describeBooking = ({ rates, deadline, ...rest }) => {
  const rooms = (Array.isArray(rates) ? rates : []).map((rate) => {
    const terms = rate?.refundTerms;
    if (!terms?.label) return null;
    const full = terms.label === REFUND_NON_REFUNDABLE || isFlagged(rate.nonRefundable);
    const rows = rate.cancellationPolicy || rate.cancellationPolicies || [];
    return {
      terms: full && terms.label !== REFUND_NON_REFUNDABLE
        ? { label: REFUND_NON_REFUNDABLE, cutoff: null, bands: [] }
        : terms,
      rows,
      price: rate.rate,
      deadline: full ? null : deadline || null,
      name: rate.roomCategory || "",
    };
  });
  if (rooms.length === 0 || rooms.some((r) => !r)) return null;

  const sameTerms = (r) =>
    r.terms.label === REFUND_NON_REFUNDABLE
      ? `${REFUND_NON_REFUNDABLE}|${Boolean(r.terms.cutoff)}`
      : JSON.stringify([
          r.terms.label,
          r.deadline ? r.deadline.getTime() : r.terms.cutoff || null,
          (r.terms.bands || []).map((b) => [b?.from || null, Number(b?.percent)]),
          r.rows.filter(isNightsRow).map((row) => [row.fromDate || null, Number(row.value)]),
        ]);
  const describe = (r, price) =>
    describeCancellation({ ...rest, terms: r.terms, rows: r.rows, deadline: r.deadline, price, confirmed: true });

  if (new Set(rooms.map(sameTerms)).size === 1) {
    const price = rooms.length === 1 ? rooms[0].price : rooms.map((r) => r.price);
    return [{ title: "", summary: describe(rooms[0], price) }];
  }
  return rooms.map((r, i) => ({
    title: `Room ${i + 1}${r.name ? ` - ${r.name}` : ""}`,
    summary: describe(r, r.price),
  }));
};

/**
 * The policy lines to save on a booking, shown on Booking Details and printed on
 * the voucher. Null when a rate has no terms to describe. Takes the same as
 * describeBooking; prices and the currency are not used.
 *
 * The voucher prints them only when every line is exactly one of the sentences in
 * PrintableCancellationPolicy.java, so a change of wording has to be made there too.
 */
export const bookingPolicyLines = (booking) => {
  const parts = describeBooking(booking);
  if (!parts) return null;
  return parts.flatMap(({ title, summary }) =>
    summary.lines.map((line) => (title ? `${title}: ${line}` : line)),
  );
};
