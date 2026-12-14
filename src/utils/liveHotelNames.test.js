import {
  announceLiveHotelName,
  applyLiveHotelNames,
  listenForLiveHotelNames,
  liveHotelNameMessage,
  rememberLiveHotelName,
  withLiveHotelName,
} from "./liveHotelNames";

// Built from char codes, so the source file holds no accented letters.
const E_ACUTE = String.fromCharCode(0xe9);
const NEW_NAME = `Le M${E_ACUTE}ridien Paris Arc De Triomphe`;
const OLD_NAME = "Le Meridien Etoile";
const IWTX = 12;
const X3 = 15;
const RATEHAWK = 14;

/** A result card as mapHotelRow makes it, with only what these tests read. */
const card = (over) => ({
  id: "s1-118-206301",
  hotelCode: "118-206301",
  name: OLD_NAME,
  channelType: "iwtx",
  apiId: IWTX,
  supplierCount: 1,
  ...over,
});

const names = (entries) =>
  entries.reduce((map, m) => rememberLiveHotelName(map, m), new Map());

describe("liveHotelNameMessage", () => {
  test("an IWTX hotel's live name is passed on, trimmed", () => {
    expect(
      liveHotelNameMessage({ apiId: "12", hotelCode: " 118-206301 ", hotelName: `  ${NEW_NAME} ` }),
    ).toEqual({ type: "live-hotel-name", apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME });
  });

  test("other suppliers are not passed on: the server keeps their old name", () => {
    expect(liveHotelNameMessage({ apiId: RATEHAWK, hotelCode: "abc", hotelName: NEW_NAME })).toBeNull();
    expect(liveHotelNameMessage({ apiId: X3, hotelCode: "118-206301", hotelName: NEW_NAME })).toBeNull();
    expect(liveHotelNameMessage({ apiId: undefined, hotelCode: "118-206301", hotelName: NEW_NAME })).toBeNull();
  });

  test("names the server would not save are not passed on either", () => {
    const base = { apiId: IWTX, hotelCode: "118-206301" };
    expect(liveHotelNameMessage({ ...base, hotelName: "" })).toBeNull();
    expect(liveHotelNameMessage({ ...base, hotelName: "   " })).toBeNull();
    expect(liveHotelNameMessage({ ...base, hotelName: null })).toBeNull();
    expect(liveHotelNameMessage({ ...base, hotelName: "Hotel" })).toBeNull();
    expect(liveHotelNameMessage({ ...base, hotelName: "x".repeat(256) })).toBeNull();
    expect(liveHotelNameMessage({ ...base, hotelName: "x".repeat(255) })).not.toBeNull();
  });

  test("a hotel without a code is not passed on", () => {
    expect(liveHotelNameMessage({ apiId: IWTX, hotelCode: "  ", hotelName: NEW_NAME })).toBeNull();
    expect(liveHotelNameMessage({ apiId: IWTX, hotelName: NEW_NAME })).toBeNull();
    expect(liveHotelNameMessage()).toBeNull();
    expect(liveHotelNameMessage(null)).toBeNull();
  });
});

describe("rememberLiveHotelName", () => {
  const message = liveHotelNameMessage({ apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME });

  test("a new name gives a new Map and leaves the old one as it was", () => {
    const before = new Map();
    const after = rememberLiveHotelName(before, message);
    expect(after).not.toBe(before);
    expect(before.size).toBe(0);
    expect(after.get("12|118-206301")).toBe(NEW_NAME);
  });

  test("a name it already holds gives the same Map, so nothing redraws", () => {
    const once = rememberLiveHotelName(new Map(), message);
    expect(rememberLiveHotelName(once, { ...message })).toBe(once);
  });
});

describe("withLiveHotelName (the booking page's hotel details)", () => {
  const live = liveHotelNameMessage({ apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME });
  const meta = {
    hotelName: OLD_NAME,
    address: "81 Boulevard Gouvion Saint-Cyr",
    starRating: 5,
    phone: "",
    hotelImage: "x.jpg",
  };
  const ownBlock = { apiId: IWTX, hotelCode: "118-206301" };

  test("booking the renamed hotel's rates books under its live name", () => {
    const out = withLiveHotelName(meta, live, ownBlock);
    expect(out).toEqual({ ...meta, hotelName: NEW_NAME });
    expect(meta.hotelName).toBe(OLD_NAME);
  });

  test("apiId and hotel code may come as text or with spaces", () => {
    const out = withLiveHotelName(meta, live, { apiId: "12", hotelCode: " 118-206301 " });
    expect(out.hotelName).toBe(NEW_NAME);
  });

  test("no live name (mapped hotel, other supplier): the card's details as they were", () => {
    expect(withLiveHotelName(meta, null, ownBlock)).toBe(meta);
  });

  test("another hotel's rates in the same reply keep the card's details", () => {
    // IWTX can answer one hotel code with two hotels.
    expect(withLiveHotelName(meta, live, { apiId: IWTX, hotelCode: "118-999" })).toBe(meta);
    expect(withLiveHotelName(meta, live, { apiId: IWTX, hotelCode: null })).toBe(meta);
  });

  test("another supplier's rates keep the card's details", () => {
    expect(withLiveHotelName(meta, live, { apiId: X3, hotelCode: "118-206301" })).toBe(meta);
    expect(withLiveHotelName(meta, live, undefined)).toBe(meta);
  });

  test("a card that already had the live name is handed over as it was", () => {
    const current = { ...meta, hotelName: NEW_NAME };
    expect(withLiveHotelName(current, live, ownBlock)).toBe(current);
  });
});

describe("applyLiveHotelNames", () => {
  const renamed = names([liveHotelNameMessage({ apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME })]);

  test("the IWTX card of that hotel shows the new name", () => {
    const [out] = applyLiveHotelNames([card()], renamed);
    expect(out.name).toBe(NEW_NAME);
    expect(out.id).toBe("s1-118-206301");
  });

  test("an admin's card without apiId is matched by its channel", () => {
    const [out] = applyLiveHotelNames([card({ apiId: 0 })], renamed);
    expect(out.name).toBe(NEW_NAME);
  });

  test("an agent's card without a channel is matched by its apiId", () => {
    const [out] = applyLiveHotelNames([card({ channelType: "" })], renamed);
    expect(out.name).toBe(NEW_NAME);
  });

  test("another supplier's card with the same hotel code keeps its name", () => {
    // X3 and IWTX share many hotel codes.
    const x3 = card({ id: "s1-x3", channelType: "x3", apiId: X3 });
    expect(applyLiveHotelNames([x3], renamed)[0].name).toBe(OLD_NAME);
  });

  test("other hotels keep their names", () => {
    const other = card({ id: "s1-other", hotelCode: "118-999", name: "Pullman Paris" });
    expect(applyLiveHotelNames([other], renamed)[0].name).toBe("Pullman Paris");
  });

  test("a mapped hotel's card keeps the group's name", () => {
    const mapped = card({ supplierCount: 3 });
    expect(applyLiveHotelNames([mapped], renamed)[0].name).toBe(OLD_NAME);
  });

  test("returns the same array when nothing changes, and never changes its input", () => {
    const unchanged = [card({ name: NEW_NAME })];
    expect(applyLiveHotelNames(unchanged, renamed)).toBe(unchanged);
    const empty = [card()];
    expect(applyLiveHotelNames(empty, new Map())).toBe(empty);
    const input = [card()];
    applyLiveHotelNames(input, renamed);
    expect(input[0].name).toBe(OLD_NAME);
  });

  test("a later name replaces an earlier one", () => {
    const later = names([
      liveHotelNameMessage({ apiId: IWTX, hotelCode: "118-206301", hotelName: "First Name" }),
      liveHotelNameMessage({ apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME }),
    ]);
    expect(applyLiveHotelNames([card()], later)[0].name).toBe(NEW_NAME);
  });

  test("copes with no cards", () => {
    expect(applyLiveHotelNames(undefined, renamed)).toBeUndefined();
    expect(applyLiveHotelNames([], renamed)).toEqual([]);
  });
});

describe("between tabs", () => {
  /** BroadcastChannel stand-in: delivers to every other open channel of the same name. */
  class FakeChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      this.closed = false;
      FakeChannel.open.push(this);
    }

    postMessage(data) {
      FakeChannel.open
        .filter((c) => c !== this && !c.closed && c.name === this.name)
        .forEach((c) => c.onmessage && c.onmessage({ data }));
    }

    close() {
      this.closed = true;
    }
  }
  FakeChannel.open = [];

  let realChannel;
  beforeAll(() => {
    realChannel = window.BroadcastChannel;
    window.BroadcastChannel = FakeChannel;
  });
  afterAll(() => {
    window.BroadcastChannel = realChannel;
  });

  test("the search tab hears the room page's IWTX name", () => {
    const heard = [];
    const stop = listenForLiveHotelNames((m) => heard.push(m));

    announceLiveHotelName({ apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME });

    expect(heard).toEqual([
      { type: "live-hotel-name", apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME },
    ]);
    stop();
  });

  test("nothing is sent for a name that must not travel", () => {
    const heard = [];
    const stop = listenForLiveHotelNames((m) => heard.push(m));

    announceLiveHotelName({ apiId: RATEHAWK, hotelCode: "abc", hotelName: NEW_NAME });
    announceLiveHotelName({ apiId: IWTX, hotelCode: "118-206301", hotelName: "Hotel" });

    expect(heard).toEqual([]);
    stop();
  });

  test("messages from elsewhere are checked again", () => {
    const heard = [];
    const stop = listenForLiveHotelNames((m) => heard.push(m));
    const other = new FakeChannel("hbs-live-hotel-names");

    other.postMessage({ type: "something-else", apiId: IWTX, hotelCode: "1", hotelName: "A" });
    other.postMessage({ type: "live-hotel-name", apiId: RATEHAWK, hotelCode: "1", hotelName: "A" });
    other.postMessage({ type: "live-hotel-name", apiId: IWTX, hotelCode: "1", hotelName: "Hotel" });
    other.postMessage(null);

    expect(heard).toEqual([]);
    stop();
  });

  test("stopping closes the channel", () => {
    const heard = [];
    const stop = listenForLiveHotelNames((m) => heard.push(m));
    stop();

    announceLiveHotelName({ apiId: IWTX, hotelCode: "118-206301", hotelName: NEW_NAME });

    expect(heard).toEqual([]);
  });

  test("a browser without BroadcastChannel just does nothing", () => {
    const saved = window.BroadcastChannel;
    window.BroadcastChannel = undefined;
    try {
      const stop = listenForLiveHotelNames(() => {});
      expect(typeof stop).toBe("function");
      expect(() => stop()).not.toThrow();
    } finally {
      window.BroadcastChannel = saved;
    }
  });
});
