/**
 * A hotel's current name, passed from its room page to the search results open
 * in other tabs of this browser.
 *
 * Suppliers rename hotels (a rebrand, a new owner). A search results card shows
 * the name saved with us, while the room page shows the supplier's live one. For
 * IWTX the server now saves the live name when the room page loads it, so the
 * next search shows it; but a search tab that is already open still holds the
 * old one. The room page announces the live name here, and that tab changes its
 * card at once (View Rooms opens the room page in a new tab, so the search stays
 * open behind it). A booking made from the room page carries the live name too
 * (withLiveHotelName), not the old one the card handed over.
 *
 * Only a supplier whose live name the server saves is announced, so a card never
 * shows a name that the next search would take back: today IWTX alone. The rules
 * match the server's (IwtxResponseMapper.refreshSavedHotelName).
 */
import { roomListApiId } from "./hotelSearchResults";

const CHANNEL_NAME = "hbs-live-hotel-names";
const MESSAGE_TYPE = "live-hotel-name";

/** Room-list apiId of each supplier whose live hotel name the server saves. */
const SUPPLIERS_SAVING_LIVE_NAMES = new Set([12]); // IWTX

/** Longest name the server saves (iwtx_hotels.hotel_name). */
const MAX_NAME_LENGTH = 255;

/** What the server shows when a supplier reply has no hotel name. Never sent. */
const MISSING_NAME = "hotel";

function nameKey(apiId, hotelCode) {
  return `${Number(apiId)}|${String(hotelCode).trim()}`;
}

/**
 * The message for this hotel, or null when its name must not be passed on: a
 * supplier whose live name the server does not save, no hotel code, or a name
 * the server would not save either.
 */
export function liveHotelNameMessage(hotel) {
  const { apiId, hotelCode, hotelName } = hotel || {};
  const id = Number(apiId);
  const code = hotelCode == null ? "" : String(hotelCode).trim();
  const name = typeof hotelName === "string" ? hotelName.trim() : "";
  if (!SUPPLIERS_SAVING_LIVE_NAMES.has(id) || code === "") return null;
  if (name === "" || name.toLowerCase() === MISSING_NAME || name.length > MAX_NAME_LENGTH) {
    return null;
  }
  return { type: MESSAGE_TYPE, apiId: id, hotelCode: code, hotelName: name };
}

function openChannel() {
  if (typeof window === "undefined" || typeof window.BroadcastChannel !== "function") {
    return null;
  }
  try {
    return new window.BroadcastChannel(CHANNEL_NAME);
  } catch (_) {
    return null;
  }
}

/** One channel per tab for sending; kept open so no message is lost on close. */
let sendingChannel = null;

/**
 * Room page: tell the search results in other tabs what this hotel is called
 * now. Does nothing for a hotel liveHotelNameMessage turns away, or in a browser
 * without BroadcastChannel. Never throws.
 */
export function announceLiveHotelName(hotel) {
  const message = liveHotelNameMessage(hotel);
  if (!message) return;
  if (!sendingChannel) sendingChannel = openChannel();
  if (!sendingChannel) return;
  try {
    sendingChannel.postMessage(message);
  } catch (_) {
    // Best effort: the next search shows the new name anyway.
  }
}

/**
 * Search page: calls onName(message) for each hotel name another tab announces.
 * Every message is checked again, whatever tab sent it. Returns the function
 * that stops listening (a useEffect cleanup).
 */
export function listenForLiveHotelNames(onName) {
  const channel = openChannel();
  if (!channel) return () => {};
  channel.onmessage = (event) => {
    const data = event?.data;
    if (!data || data.type !== MESSAGE_TYPE) return;
    const message = liveHotelNameMessage(data);
    if (message) onName(message);
  };
  return () => channel.close();
}

/**
 * `liveNames` (a Map) with an announced name in it, replacing an older one. The
 * same Map when it already holds that name (a room page announces each time its
 * rooms update), else a new one: the given Map is never changed.
 */
export function rememberLiveHotelName(liveNames, message) {
  const key = nameKey(message.apiId, message.hotelCode);
  if (liveNames.get(key) === message.hotelName) return liveNames;
  const next = new Map(liveNames);
  next.set(key, message.hotelName);
  return next;
}

/**
 * The hotel details (`meta`: hotelName, address, …) a booking hands to the
 * booking page, which books under meta.hotelName. When the rates being booked
 * are the renamed hotel's (`booked`: the supplier block's apiId and hotelId) and
 * the room page has its live name (`liveName`, from liveHotelNameMessage), the
 * live name, so the booking, its voucher and the next search card agree. Else
 * `meta` itself, the details as the search card handed them over.
 */
export function withLiveHotelName(meta, liveName, booked) {
  if (!liveName || !booked) return meta;
  if (Number(booked.apiId) !== liveName.apiId) return meta;
  if (booked.hotelCode == null || String(booked.hotelCode).trim() !== liveName.hotelCode) {
    return meta;
  }
  if (meta?.hotelName === liveName.hotelName) return meta;
  return { ...(meta || {}), hotelName: liveName.hotelName };
}

/**
 * The cards with every remembered name applied, matched by supplier and hotel
 * code. A card of a mapped hotel (sold by several suppliers) keeps its name:
 * that is the group's, not one supplier's. Returns the same array when nothing
 * changes, so React does not redraw for nothing.
 */
export function applyLiveHotelNames(cards, liveNames) {
  if (!Array.isArray(cards) || !liveNames || liveNames.size === 0) return cards;
  let changed = false;
  const next = cards.map((card) => {
    if (!card || card.hotelCode == null || Number(card.supplierCount) > 1) return card;
    const name = liveNames.get(nameKey(roomListApiId(card), card.hotelCode));
    if (!name || name === card.name) return card;
    changed = true;
    return { ...card, name };
  });
  return changed ? next : cards;
}
