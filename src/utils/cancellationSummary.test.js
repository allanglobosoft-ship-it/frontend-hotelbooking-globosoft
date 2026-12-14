import { bookingPolicyLines, describeBooking, describeCancellation } from "./cancellationSummary";

const NIGHT = [{ percentOrAmount: "NIGHTS", value: 1 }];
const money = (n) => `AED ${n.toFixed(2)}`;
const on = (y, m, d) => new Date(y, m - 1, d);

const describe_ = (over) =>
  describeCancellation({
    rows: [],
    price: 4074.63,
    nights: 4,
    checkIn: "2026-12-20",
    formatPrice: money,
    today: on(2026, 12, 1),
    ...over,
  });

describe("describeCancellation", () => {
  it("says one sentence when one charge applies from now to the end (logged: Palm Deluxe Double)", () => {
    const s = describe_({
      terms: {
        label: "PARTIAL",
        cutoff: "2026-11-28",
        bands: [
          { from: "2026-11-30", percent: 25 },
          { from: "2026-12-01", percent: 25 },
        ],
      },
      rows: [...NIGHT, ...NIGHT],
      checkIn: "2026-12-01",
    });
    expect(s.tone).toBe("warning");
    expect(s.text).toBe(
      "Free cancellation is no longer available. If you cancel, or the guest does not arrive (no-show), " +
        "1 night (about AED 1018.66) will be charged.",
    );
    expect(s.periods).toEqual([]);
    expect(s.note).toContain("AED 4074.63 for 4 nights");
  });

  it("shows the same last free day as the rate card, and the charge from the day after", () => {
    const s = describe_({
      terms: { label: "FLEXIBLE", cutoff: "2026-12-16", bands: [{ from: "2026-12-18", percent: 100 }] },
    });
    expect(s.tone).toBe("success");
    expect(s.title).toBe("Free cancellation until 16 Dec 2026, 11:59 PM (UAE)");
    expect(s.periods).toEqual([
      { when: "Until 16 Dec 2026, 11:59 PM (UAE)", charge: "Free", amount: "", free: true, now: true },
      {
        when: "From 17 Dec 2026, including no-show",
        charge: "Full amount",
        amount: "AED 4074.63",
        free: false,
        now: false,
      },
    ]);
  });

  it("is still free on the last free day, and no longer the day after", () => {
    const terms = { label: "FLEXIBLE", cutoff: "2026-12-16", bands: [{ from: "2026-12-18", percent: 25 }] };
    expect(describe_({ terms, rows: NIGHT, today: on(2026, 12, 16) }).tone).toBe("success");
    expect(describe_({ terms, rows: NIGHT, today: on(2026, 12, 17) }).tone).toBe("warning");
  });

  it("lists each step when the charge rises, and names the check-in day", () => {
    const terms = {
      label: "FLEXIBLE",
      cutoff: "2026-12-16",
      bands: [
        { from: "2026-12-18", percent: 50 },
        { from: "2026-12-20", percent: 100 },
      ],
    };
    expect(describe_({ terms }).periods.map((p) => [p.when, p.charge, p.amount])).toEqual([
      ["Until 16 Dec 2026, 11:59 PM (UAE)", "Free", ""],
      ["17 Dec 2026 to 19 Dec 2026", "50% of the price", "AED 2037.32"],
      ["From 20 Dec 2026 (check-in day), including no-show", "Full amount", "AED 4074.63"],
    ]);
    const later = describe_({ terms: { ...terms, label: "PARTIAL" }, today: on(2026, 12, 18) });
    expect(later.text).toContain("If you cancel now, 50% of the price (AED 2037.32) will be charged.");
    expect(later.periods.map((p) => [p.when, p.now])).toEqual([
      ["From now until 19 Dec 2026", true],
      ["From 20 Dec 2026 (check-in day), including no-show", false],
    ]);
  });

  it("joins the supplier's repeated rows into one line", () => {
    const s = describe_({
      terms: {
        label: "FLEXIBLE",
        cutoff: "2026-12-16",
        bands: [
          { from: "2026-12-18", percent: 25 },
          { from: "2026-12-20", percent: 25 },
        ],
      },
      rows: [...NIGHT, ...NIGHT],
    });
    expect(s.periods).toHaveLength(2);
    expect(s.periods[1]).toMatchObject({
      when: "From 17 Dec 2026, including no-show",
      charge: "1 night",
      amount: "about AED 1018.66",
    });
  });

  it("says nights only when the supplier charges by the night", () => {
    const terms = { label: "FLEXIBLE", cutoff: "2026-12-16", bands: [{ from: "2026-12-18", percent: 33.33 }] };
    const charge = (rows) => describe_({ terms, rows, nights: 3 }).periods[1].charge;
    expect(charge(NIGHT)).toBe("1 night");
    expect(charge([{ percentOrAmount: "P", value: 33.33 }])).toBe("33.33% of the price");
    expect(
      describe_({
        terms: { ...terms, bands: [{ from: "2026-12-18", percent: 50 }] },
        rows: [{ percentOrAmount: "NIGHTS", value: 2 }],
      }).periods[1].charge,
    ).toBe("2 nights");
  });

  it("says non-refundable in one sentence, with the amount", () => {
    const s = describe_({ terms: { label: "NON_REFUNDABLE", cutoff: null, bands: [], chargeNowPercent: 100 } });
    expect(s.tone).toBe("danger");
    expect(s.text).toBe(
      "This room cannot be cancelled free of charge. If you cancel, or the guest does not arrive (no-show), " +
        "the full amount of AED 4074.63 will be charged.",
    );
    expect(s.periods).toEqual([]);
  });

  it("says so when the free days of a full-charge rate are over", () => {
    const s = describe_({
      terms: { label: "NON_REFUNDABLE", cutoff: "2026-11-20", bands: [{ from: "2026-11-22", percent: 100 }] },
    });
    expect(s.tone).toBe("danger");
    expect(s.text).toMatch(/^Free cancellation is no longer available\./);
    expect(s.text).not.toContain("2026");
  });

  it("counts a charge of 99.5% or more as the full amount, as the refund rule does", () => {
    const s = describe_({
      terms: { label: "FLEXIBLE", cutoff: "2026-12-16", bands: [{ from: "2026-12-18", percent: 99.99 }] },
    });
    expect(s.periods[1].charge).toBe("Full amount");
  });

  it("leaves amounts out when there is no price, and returns null without terms", () => {
    const terms = { label: "FLEXIBLE", cutoff: "2026-12-16", bands: [{ from: "2026-12-18", percent: 50 }] };
    const s = describe_({ terms, price: 0 });
    expect(s.periods[1].amount).toBe("");
    expect(s.note).toBe("The final charges are confirmed before you book.");
    expect(describe_({ terms: undefined })).toBeNull();
    expect(describe_({ terms: {} })).toBeNull();
  });

  it("describes a rate with no charge at all", () => {
    const s = describe_({ terms: { label: "FLEXIBLE", cutoff: null, bands: [] } });
    expect([s.tone, s.title, s.periods.length]).toEqual(["success", "Free cancellation", 0]);
  });
});

describe("describeBooking (booking page)", () => {
  const room = (over) => ({
    refundTerms: { label: "FLEXIBLE", cutoff: "2026-12-16", bands: [{ from: "2026-12-18", percent: 50 }] },
    nonRefundable: "N",
    rate: "1000.00",
    roomCategory: "Deluxe",
    cancellationPolicy: [{ percentOrAmount: "P", value: 50, fromDate: "2026-12-18" }],
    ...over,
  });
  const nonRefundable = room({
    refundTerms: { label: "NON_REFUNDABLE", cutoff: null, bands: [] },
    nonRefundable: "Y",
    cancellationPolicy: [],
  });
  const book = (rates, over) =>
    describeBooking({
      rates,
      deadline: on(2026, 12, 16),
      nights: 4,
      checkIn: "2026-12-20",
      formatPrice: money,
      chargesLine: "From 17th Dec 2026, cancellation charges will be applied",
      today: on(2026, 12, 1),
      ...over,
    });

  it("keeps the popup's own line about when charges begin", () => {
    const [{ title, summary }] = book([room()]);
    expect(title).toBe("");
    expect(summary.title).toBe("Free cancellation until 16 Dec 2026, 11:59 PM (UAE)");
    expect(summary.text).toBe("From 17th Dec 2026, cancellation charges will be applied:");
    expect(summary.note).toBe("Based on this room's price of AED 1000.00 for 4 nights.");
    expect(summary.periods[1]).toMatchObject({ when: "From 17 Dec 2026, including no-show", amount: "AED 500.00" });
  });

  it("says 1 night, with the real first night's price, and no longer says about", () => {
    const [{ summary }] = book([
      room({
        refundTerms: { label: "FLEXIBLE", cutoff: "2026-12-16", bands: [{ from: "2026-12-18", percent: 62.5 }] },
        cancellationPolicy: [{ percentOrAmount: "NIGHTS", value: 1, fromDate: "2026-12-18" }],
      }),
    ]);
    expect(summary.periods[1]).toMatchObject({ charge: "1 night", amount: "AED 625.00" });
  });

  it("does not call a percent charge a night because a night row starts on another day", () => {
    const [{ summary }] = book([
      room({
        cancellationPolicy: [
          { percentOrAmount: "P", value: 50, fromDate: "2026-12-18" },
          { percentOrAmount: "NIGHTS", value: 1, fromDate: "2026-12-20" },
        ],
      }),
    ]);
    expect(summary.periods[1].charge).toBe("50% of the price");
  });

  it("describes rooms on the same terms together, adding up their prices", () => {
    const out = book([room(), room({ rate: "333.33" })]);
    expect(out).toHaveLength(1);
    // Room by room, as the refund is worked out: 500.00 + 166.67.
    expect(out[0].summary.periods[1].amount).toBe("AED 666.67");
    expect(out[0].summary.note).toBe("Based on the total price of AED 1333.33 for 2 rooms and 4 nights.");
  });

  it("describes a later room from the booking's deadline, which is the earliest room's", () => {
    const later = room({
      refundTerms: { label: "FLEXIBLE", cutoff: "2026-12-18", bands: [{ from: "2026-12-20", percent: 100 }] },
    });
    const out = book([room(), later]);
    expect(out.map((o) => o.title)).toEqual(["Room 1 - Deluxe", "Room 2 - Deluxe"]);
    out.forEach(({ summary }) =>
      expect(summary.title).toBe("Free cancellation until 16 Dec 2026, 11:59 PM (UAE)"),
    );
    expect(out[1].summary.periods[1].when).toBe("From 17 Dec 2026, including no-show");
  });

  it("charges a non-refundable room in full and keeps the other room's own terms", () => {
    const out = book([nonRefundable, room()]);
    expect(out[0].summary.text).toContain("the full amount of AED 1000.00 will be charged.");
    expect(out[1].summary.tone).toBe("success");
  });

  it("says once that no room can be cancelled free of charge", () => {
    const out = book([nonRefundable, nonRefundable], { deadline: null, chargesLine: "" });
    expect(out).toHaveLength(1);
    expect(out[0].summary.text).toBe(
      "These rooms cannot be cancelled free of charge. If you cancel, or the guest does not arrive (no-show), " +
        "the full amount of AED 2000.00 will be charged.",
    );
  });

  it("goes by the room's own flag when its terms say otherwise", () => {
    const [{ summary }] = book([room({ nonRefundable: "Y" })], { deadline: null });
    expect(summary.title).toBe("Non-refundable");
  });

  it("returns null when a room has no terms, so the page shows the rows as before", () => {
    expect(book([room(), room({ refundTerms: null })])).toBeNull();
    expect(book([])).toBeNull();
  });
});

describe("bookingPolicyLines (saved on the booking)", () => {
  const room = (terms, over) => ({ refundTerms: terms, nonRefundable: "N", rate: "1000.00", roomCategory: "Deluxe", ...over });
  const lines = (rates, over) =>
    bookingPolicyLines({
      rates,
      deadline: on(2026, 12, 16),
      nights: 4,
      checkIn: "2026-12-20",
      today: on(2026, 12, 1),
      ...over,
    });
  const rising = {
    label: "FLEXIBLE",
    cutoff: "2026-12-16",
    bands: [
      { from: "2026-12-18", percent: 50 },
      { from: "2026-12-20", percent: 100 },
    ],
  };

  it("says when it is free and what each step costs", () => {
    expect(lines([room(rising)])).toEqual([
      "Free cancellation until 16 Dec 2026, 11:59 PM (UAE).",
      "From 17 Dec 2026 to 19 Dec 2026: 50% of the price will be charged.",
      "From 20 Dec 2026 (check-in day), including no-show: the full amount will be charged.",
    ]);
  });

  it("uses dates, never now, for a booking made after its free days", () => {
    const partial = { ...rising, label: "PARTIAL" };
    expect(lines([room(partial)], { today: on(2026, 12, 18) })).toEqual([
      "No free cancellation.",
      "Until 19 Dec 2026: 50% of the price will be charged.",
      "From 20 Dec 2026 (check-in day), including no-show: the full amount will be charged.",
    ]);
    const night = room(
      { label: "PARTIAL", cutoff: "2026-11-28", bands: [{ from: "2026-11-30", percent: 25 }] },
      { cancellationPolicy: [{ percentOrAmount: "NIGHTS", value: 1, fromDate: "2026-11-30" }] },
    );
    expect(lines([night], { deadline: on(2026, 11, 28) })).toEqual([
      "No free cancellation.",
      "On cancellation or no-show: 1 night will be charged.",
    ]);
  });

  it("carries no price, whatever is passed in", () => {
    const text = lines([room(rising), room({ label: "NON_REFUNDABLE", cutoff: null, bands: [] })], {
      formatPrice: money,
      chargesLine: "From 17th Dec 2026, cancellation charges will be applied",
    }).join(" ");
    expect(text).not.toContain("AED");
    expect(text).not.toContain("1000");
  });

  it("names the room when the rooms differ", () => {
    const out = lines([room({ label: "NON_REFUNDABLE", cutoff: null, bands: [] }), room(rising)]);
    expect(out[0]).toBe(
      "Room 1 - Deluxe: Non-refundable. The full amount will be charged on cancellation or no-show.",
    );
    expect(out[1]).toBe("Room 2 - Deluxe: Free cancellation until 16 Dec 2026, 11:59 PM (UAE).");
  });

  it("returns null without terms, so the supplier's rows are saved as before", () => {
    expect(lines([room(null)])).toBeNull();
  });
});
