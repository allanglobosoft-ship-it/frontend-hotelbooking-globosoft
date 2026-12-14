import {
  REFUND_FLEXIBLE,
  REFUND_NON_REFUNDABLE,
  REFUND_PARTIAL,
  chargeNowText,
  labelOfRate,
  labelOfStatus,
  recheckChanges,
  refundFilterMatches,
  refundFilterOfPolicy,
  refundLabelText,
  refundPolicyOfFilter,
  repricedTerms,
  statusText,
  uaeToday,
  worstLabel,
} from "./refundLabel";

describe("labelOfRate", () => {
  it("reads the backend's answer first", () => {
    expect(labelOfRate({ refundTerms: { label: REFUND_PARTIAL }, nonRefundable: false })).toBe(REFUND_PARTIAL);
  });

  it("falls back to the flag for a rate without the field", () => {
    expect(labelOfRate({ nonRefundable: true })).toBe(REFUND_NON_REFUNDABLE);
    expect(labelOfRate({ nonRefundable: "Y" })).toBe(REFUND_NON_REFUNDABLE);
    expect(labelOfRate({ nonRefundable: false })).toBe(REFUND_FLEXIBLE);
    expect(labelOfRate({})).toBe(REFUND_FLEXIBLE);
  });
});

describe("stored statuses", () => {
  it("print the new words and never change the stored value", () => {
    expect(statusText("Flexi")).toBe("Flexible");
    expect(statusText("Refundable")).toBe("Flexible");
    expect(statusText("Non-Refundable")).toBe("Non Refundable");
    expect(labelOfStatus(null)).toBeNull();
    expect(statusText(null)).toBe("");
  });
});

describe("words", () => {
  it("match the approved labels exactly", () => {
    expect(refundLabelText(REFUND_FLEXIBLE)).toBe("Flexible");
    expect(refundLabelText(REFUND_PARTIAL)).toBe("Flexible - Partial");
    expect(refundLabelText(REFUND_NON_REFUNDABLE)).toBe("Non Refundable");
  });
});

describe("refundFilterMatches", () => {
  it("lets everything through with no box ticked", () => {
    expect(refundFilterMatches({}, REFUND_PARTIAL)).toBe(true);
  });

  it("keeps Partial out of the Flexible box", () => {
    expect(refundFilterMatches({ refundable: true }, REFUND_FLEXIBLE)).toBe(true);
    expect(refundFilterMatches({ refundable: true }, REFUND_PARTIAL)).toBe(false);
    expect(refundFilterMatches({ partial: true }, REFUND_PARTIAL)).toBe(true);
    expect(refundFilterMatches({ nonRefundable: true }, REFUND_FLEXIBLE)).toBe(false);
  });

  it("allows two boxes together", () => {
    const both = { refundable: true, nonRefundable: true };
    expect(refundFilterMatches(both, REFUND_FLEXIBLE)).toBe(true);
    expect(refundFilterMatches(both, REFUND_NON_REFUNDABLE)).toBe(true);
    expect(refundFilterMatches(both, REFUND_PARTIAL)).toBe(false);
  });
});

describe("Refund Policy value handed from the search to the room list", () => {
  const BOXES = [
    ["refundable", { refundable: true, partial: false, nonRefundable: false }, REFUND_FLEXIBLE],
    ["partial", { refundable: false, partial: true, nonRefundable: false }, REFUND_PARTIAL],
    ["nonRefundable", { refundable: false, partial: false, nonRefundable: true }, REFUND_NON_REFUNDABLE],
  ];

  it.each(BOXES)("%s ticks the same box on both pages", (policy, boxes) => {
    expect(refundPolicyOfFilter(boxes)).toBe(policy);
    expect(refundFilterOfPolicy(policy)).toEqual(boxes);
  });

  it.each(BOXES)("%s keeps only rates with the matching label", (policy, _boxes, code) => {
    const passed = refundFilterOfPolicy(policy);
    const kept = [REFUND_FLEXIBLE, REFUND_PARTIAL, REFUND_NON_REFUNDABLE].filter((c) =>
      refundFilterMatches(passed, c),
    );
    expect(kept).toEqual([code]);
  });

  it("reads the value case-insensitively, as the backend does", () => {
    expect(refundFilterOfPolicy(" NonRefundable ")).toEqual(BOXES[2][1]);
    expect(refundFilterOfPolicy("PARTIAL")).toEqual(BOXES[1][1]);
  });

  it("has no value with no box ticked", () => {
    expect(refundPolicyOfFilter({ refundable: false, partial: false, nonRefundable: false })).toBeUndefined();
    expect(refundPolicyOfFilter(undefined)).toBeUndefined();
  });

  it("ticks nothing for no value or one it doesn't know", () => {
    expect(refundFilterOfPolicy(undefined)).toBeNull();
    expect(refundFilterOfPolicy(null)).toBeNull();
    expect(refundFilterOfPolicy("")).toBeNull();
    expect(refundFilterOfPolicy("refundable,partial")).toBeNull();
    expect(refundFilterOfPolicy("FLEXIBLE")).toBeNull();
  });
});

describe("worstLabel", () => {
  it("takes the worst room", () => {
    expect(worstLabel([REFUND_FLEXIBLE, REFUND_NON_REFUNDABLE])).toBe(REFUND_NON_REFUNDABLE);
    expect(worstLabel([REFUND_FLEXIBLE, REFUND_PARTIAL])).toBe(REFUND_PARTIAL);
    expect(worstLabel([REFUND_FLEXIBLE])).toBe(REFUND_FLEXIBLE);
    expect(worstLabel([])).toBeNull();
  });
});

describe("chargeNowText", () => {
  it("states a partial charge only", () => {
    expect(chargeNowText({ refundTerms: { chargeNowPercent: 50 } })).toBe("Cancelling now costs 50% of the booking");
    expect(chargeNowText({ refundTerms: { chargeNowPercent: 12.5 } })).toBe("Cancelling now costs 12.50% of the booking");
    expect(chargeNowText({ refundTerms: { chargeNowPercent: 100 } })).toBe("");
    expect(chargeNowText({ refundTerms: { chargeNowPercent: 0 } })).toBe("");
    expect(chargeNowText({})).toBe("");
  });
});

describe("repricedTerms", () => {
  const list = { label: REFUND_FLEXIBLE, cutoff: "2026-12-03" };

  it("takes the price check's own terms when it sends them", () => {
    const live = { label: REFUND_PARTIAL, cutoff: "2026-11-26", chargeNowPercent: 25 };
    expect(repricedTerms("N", list, live)).toBe(live);
    expect(repricedTerms("Y", list, { label: REFUND_NON_REFUNDABLE }).label).toBe(REFUND_NON_REFUNDABLE);
  });

  it("keeps the list's terms when it sends only a flag", () => {
    expect(repricedTerms("N", list)).toBe(list);
    expect(repricedTerms("N", list, null)).toBe(list);
    expect(repricedTerms("Y", list).label).toBe(REFUND_NON_REFUNDABLE);
  });
});

describe("recheckChanges", () => {
  const room = (rate, label, cutoff, searched) => ({
    rate,
    refundTerms: { label, cutoff },
    searched,
  });
  const was = (rate, label, cutoff) => ({ rate, refundTerms: { label, cutoff } });

  it("is null for suppliers that carry no list figures", () => {
    expect(recheckChanges([room("100", REFUND_FLEXIBLE, "2026-12-20")])).toBeNull();
    expect(recheckChanges(null)).toBeNull();
  });

  it("sees a changed price, also when the check sends text", () => {
    const c = recheckChanges([
      room("4509.36", REFUND_FLEXIBLE, "2026-12-20", was(4740.36, REFUND_FLEXIBLE, "2026-12-20")),
    ]);
    expect(c).toMatchObject({ priceChanged: true, before: 4740.36, after: 4509.36, termsChanged: false });
  });

  it("says nothing when nothing changed", () => {
    const c = recheckChanges([
      room("4509.36", REFUND_FLEXIBLE, "2026-12-20", was(4509.36, REFUND_FLEXIBLE, "2026-12-20")),
    ]);
    expect(c).toMatchObject({ priceChanged: false, termsChanged: false });
  });

  it("sees a changed label or last free day, and reports the worst room", () => {
    expect(
      recheckChanges([
        room(100, REFUND_FLEXIBLE, "2026-12-18", was(100, REFUND_FLEXIBLE, "2026-12-20")),
      ]),
    ).toMatchObject({ termsChanged: true, cutoff: "2026-12-18" });
    expect(
      recheckChanges([
        room(100, REFUND_FLEXIBLE, "2026-12-20", was(100, REFUND_FLEXIBLE, "2026-12-20")),
        room(100, REFUND_NON_REFUNDABLE, null, was(100, REFUND_FLEXIBLE, "2026-12-20")),
      ]),
    ).toMatchObject({ termsChanged: true, label: REFUND_NON_REFUNDABLE });
  });

  it("does not report a date on a rate that was non-refundable all along", () => {
    expect(
      recheckChanges([
        room(100, REFUND_NON_REFUNDABLE, null, was(100, REFUND_NON_REFUNDABLE, "2026-11-01")),
      ]),
    ).toMatchObject({ termsChanged: false });
  });
});

describe("uaeToday", () => {
  it("uses the UAE date, not the browser's", () => {
    // 21:30 UTC on 5 Nov is already 01:30 on 6 Nov in the UAE.
    const d = uaeToday(new Date("2026-11-05T21:30:00Z"));
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(10);
    expect(d.getDate()).toBe(6);
  });

  it("stays on the same day before midnight in the UAE", () => {
    const d = uaeToday(new Date("2026-11-05T19:30:00Z"));
    expect(d.getDate()).toBe(5);
  });
});
