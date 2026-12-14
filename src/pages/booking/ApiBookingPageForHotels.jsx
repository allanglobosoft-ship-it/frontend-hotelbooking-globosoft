import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  FaHotel,
  FaCalendarAlt,
  FaUsers,
  FaUtensils,
  FaCheckCircle,
} from "react-icons/fa";
import Sidebar from "../../components/Sidebar";
import TopBar from "../../components/TopBar";
import "../../styles/HotelBookingPage.css";
import {
  Container,
  Row,
  Col,
  Card,
  Form,
  Button,
  Accordion,
  Alert,
  Badge,
  Modal,
  Spinner,
} from "react-bootstrap";
import axiosInstance from "../../components/AxiosInstance";
import { blockSupplierBooking, isSupplierLogin } from "../../utils/supplierBookingAccess";
import toast from "react-hot-toast";
import RefundBadge from "../../components/RefundBadge";
import { labelOfRate, refundLabelText } from "../../utils/refundLabel";
import { toLocalDateTime, formatDateTime } from "../../utils/dateUtils";
import {
  GrnRefundBadge,
  GrnDeadlinePill,
  GrnPolicyBlock,
  grnPolicyFromRate,
  grnIsBundledSelection,
} from "../../components/grn/GrnPolicy";
import QuotationPdfCard from "../../components/quotation/QuotationPdfCard";
import {
  displayHotelName,
  hideSupplierName,
  supplierText,
} from "../../utils/supplierDisplay";
import {
  RateDeadlinePill,
  resolveDeadlineDate,
  isNonRefundable,
  isExactDeadline,
  isResolvedDeadlinePassed,
  formatResolvedDeadline,
  chargesFromLine,
  alignFirstChargeBand,
  parseSupplierDate,
  ratehawkPolicyLine,
  DEADLINE_TIME_EOD,
} from "../../utils/rateDeadline";
import { bookingPolicyLines, describeBooking } from "../../utils/cancellationSummary";
import CancellationSummary from "../../components/roomlist/CancellationSummary";
import { orderIdPathSegment } from "../../utils/urlSafety";
import {
  CCAVENUE_OUTCOME,
  confirmCCAvenuePayment,
} from "../../utils/ccavenuePayment";
import {
  SUPPLIER_BOOKING_TIMEOUT_MS,
  SUPPLIER_SEARCH_TIMEOUT_MS,
} from "../../config/apiTimeouts";

// Online-payment gateways offered when the agent's credit is short.
// Mirrors the same list Inhouse HotelBookingPage.jsx uses (line 25) so
// both booking pages present the same choices. Kept as a single-item list
// today because CC Avenue is the only wired gateway; selecting it navigates
// to /payment/ccavenue-redirect for the real hosted-page flow. A second
// gateway can be added later without further changes here.
const PAYMENT_GATEWAYS = [
  { id: "ccavenue", name: "CC Avenue", desc: "Cards, UPI, Net Banking" },
];

// Same 11-chip list Inhouse HotelBookingPage uses so the two pages read
// identically. Kept as a top-level constant so it stays out of render
// deps.
const SPECIAL_REQUEST_OPTIONS = [
  "Early Check-In",
  "Non-Smoking Rooms",
  "High Floor",
  "VIP Client",
  "Late Check-In",
  "Inter-connecting rooms",
  "Low Floor",
  "Room with Bathtub",
  "Late check-Out",
  "Honeymooners / Anniversary",
  "Smoking Room",
];

// ATHARVA policy text comes back with raw <div>/<br/>/<p>/<ul>/<li> tags
// mixed with plain text. Modal renders it as free text — turn block-level
// tags into line breaks, list items into bullets, drop the rest, and decode
// the handful of HTML entities the supplier actually emits.
const stripPolicyHtml = (raw) => {
  if (raw == null) return "";
  let s = String(raw);
  s = s.replace(/<\s*br\s*\/?\s*>/gi, "\n");
  s = s.replace(/<\s*\/(p|div|ul|h[1-6])\s*>/gi, "\n");
  s = s.replace(/<\s*(p|div|ul|h[1-6])[^>]*>/gi, "\n");
  s = s.replace(/<\s*li[^>]*>/gi, "\n• ");
  s = s.replace(/<\s*\/li\s*>/gi, "");
  s = s.replace(/<[^>]+>/g, "");
  s = s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  return s.trim();
};

// A supplier policy row that only states the free-cancellation window — one
// line beginning "Free cancellation until …" that charges nothing. Atharva V2
// ("… (Indian Standard Time)."), Darina, RateHawk ("… this time.") and the
// IWTX / X3 text generator all write one. The policy popup replaces it with
// "From <date>, cancellation charges will be applied", taken from the same
// deadline the room header shows, because the supplier's date is its own
// cut-off before the one-day safety buffer and so reads a day later.
const isFreeCancellationRow = (p) => {
  const text = stripPolicyHtml(p?.policyText);
  if (!/^free cancellation until\b/i.test(text) || text.includes("\n")) return false;
  const v = p?.value;
  return v == null || v === "" || Number(v) === 0;
};

// Suppliers that support "Hold Room and Pay Later" on this page.
//
// ATHARVA (3) is NOT listed: it has a real supplier-side hold endpoint
// (HCreateBooking VoucherBooking=false → status KK) and its own picker gate
// further down, which stays exactly as it was.
//
// For the suppliers listed here there is no hold endpoint, so a hold is a
// REAL booking whose agent-credit settlement is deferred to the operator's
// Reconfirm click. That is only offered while the rate is still inside its
// free-cancellation window, so the deadline job can release the room at the
// supplier for free if nobody reconfirms. Add an apiId here only once its
// backend create path honours bookingConfirmation="Hold & Book Later".
const GRN_API_ID = 20;
// IWTX (12) — backend hold branch added 2026-09-29 in IwtxHotelBookingService
// mirroring the GRN pattern: isHoldRoomPayLater() gate, pre-flight refusal
// outside the free-cxl window, deferred credit deduction, "On Reconfirmation"
// voucher marker, on-hold email. Auto-cancel uses the existing IWTX cancel
// adapter registered in SupplierCancellationDispatcher.
const IWTX_API_ID = 12;
// GoGlobal (21) — backend hold branch added 2026-09-29 in
// GoGlobalHotelBookingService using the same pattern. GoGlobal's C/RQ
// status is overridden to "Confirmed / On Reconfirmation" on hold; the
// existing GoGlobal cancel adapter handles the auto-cancel path.
const GOGLOBAL_API_ID = 21;
// X3 (15) and Darina (16) — backend hold branch added 2026-11-11 in
// X3HotelBookingService and DarinaHotelBookingService through the shared
// SupplierHoldRule: same deadline refusal and deferred credit as IWTX. The
// auto-cancel uses their existing cancel adapters in SupplierCancellationDispatcher.
const X3_API_ID = 15;
const DARINA_API_ID = 16;
// ATHARVA_V2 (22) — separate from ATHARVA (3). Holds work like GoGlobal: the
// booking is vouchered at the supplier and the agent's credit is taken at
// Reconfirm (AtharvaV2HotelBookingService via SupplierHoldRule); the deadline
// job cancels an unconfirmed hold through its cancel adapter.
const ATHARVA_V2_API_ID = 22;
export const HOLD_CAPABLE_API_IDS = new Set([
  GRN_API_ID,
  IWTX_API_ID,
  GOGLOBAL_API_ID,
  X3_API_ID,
  DARINA_API_ID,
  ATHARVA_V2_API_ID,
]);

/**
 * The booking's overall free-cancellation deadline, as a Date at local
 * midnight, or null when no deadline applies.
 *
 * Delegates to resolveDeadlineDate — the SAME helper RateDeadlinePill renders
 * — so the date shown, the date persisted, and the "can this be held?" gate
 * are one value by construction.
 *
 * This used to carry its own arithmetic (earliest cancellation-policy fromDate
 * minus 2 days, plus a Darina special case), while the pill resolved
 * fromDate − 1. The two therefore disagreed by a day for every supplier that
 * falls back to policy rows: the operator was shown one cut-off and a
 * different one was saved against the booking. Delegating removes the second
 * copy of the rule rather than trying to keep two in step.
 *
 * The old Darina (16) special case is gone because resolveDeadlineDate already
 * prefers rate.deadlineDate over the policy rows, which is exactly what that
 * branch existed to force — and it now picks it up for Atharva and GoGlobal
 * too, which the old code did not.
 *
 * Non-refundable rates have no free-cancellation window at all → null, rather
 * than a fabricated past date that anything reading deadlineDate literally
 * would misinterpret. Matches what the pill shows for the same rate.
 *
 * The overall deadline is the EARLIEST across the selected rates. The
 * SUPPLIER_DEADLINE_BUFFER_DAYS / GRN_DEADLINE_BUFFER_DAYS buffer is already
 * baked into what resolveDeadlineDate returns — do NOT subtract it again here.
 *
 * RateHawk: resolveDeadlineDate returns its exact UAE time (no buffer), which
 * keeps its time of day here; every other deadline is a day, at midnight.
 *
 * Note this also moves GRN's "Hold Room and Pay Later" gate, since
 * isHoldEligible calls this function for every supplier in HOLD_CAPABLE_API_IDS.
 * That is the intended behaviour: a hold is offered only while buffered
 * free-cancellation time remains, and the backend re-checks the same persisted
 * deadlineDate before holding.
 */
const deriveDeadlineDate = (selectedRates) => {
  const deadlines = (selectedRates || [])
    .map((rate) => (isNonRefundable(rate?.nonRefundable) ? null : resolveDeadlineDate(rate)))
    .filter((d) => d !== null);

  if (deadlines.length === 0) return null;
  const earliest = new Date(Math.min(...deadlines.map((d) => d.getTime())));
  if (!isExactDeadline(earliest)) earliest.setHours(0, 0, 0, 0);
  return earliest;
};

/** IWTX: what its cancellation wording is built from, with the deadline this page saves. */
const iwtxBookingTerms = (bookingData, formatPrice) => {
  const rates = bookingData?.selectedRate || [];
  const deadline = deriveDeadlineDate(rates);
  const checkIn = parseSupplierDate(bookingData?.payload?.checkInDate);
  const checkOut = parseSupplierDate(bookingData?.payload?.checkOutDate);
  return {
    rates,
    deadline,
    nights: checkIn && checkOut ? Math.round((checkOut - checkIn) / 86400000) : 0,
    checkIn: bookingData?.payload?.checkInDate,
    formatPrice,
    timeLabel: DEADLINE_TIME_EOD,
    chargesLine: chargesFromLine(deadline) || "",
  };
};

/**
 * True when ANY selected room is non-refundable — flagged by the supplier,
 * or carrying no free-cancellation date at all (exactly what RateDeadlinePill
 * labels "Non-refundable — no free cancellation"). A non-refundable booking
 * is never offered "Hold Room and Pay Later", for any supplier: a held room
 * that is not reconfirmed in time gets cancelled, and on a non-refundable
 * rate that cancellation is charged in full.
 */
const hasNonRefundableRate = (selectedRates) =>
  (selectedRates || []).some(
    (rate) => isNonRefundable(rate?.nonRefundable) || !resolveDeadlineDate(rate),
  );

/**
 * GRN (apiId 20): human-readable cancellation-policy lines for the create
 * payload / Booking Details / voucher. Bundled rate (all rooms share one
 * rate key) → one common set; non-bundled → one set per room, prefixed
 * "Room N (category):" because each room's policy differs.
 */
const buildGrnPolicyLines = (selectedRates) => {
  const rates = Array.isArray(selectedRates) ? selectedRates : [];
  if (rates.length === 0) return [];
  const linesFor = (rate) => {
    const p = grnPolicyFromRate(rate);
    if (!p) return [];
    const out = [];
    if (p.refundCategory === "FULLY_REFUNDABLE" && p.freeCancellationUntil) {
      out.push(`Fully refundable: free cancellation until ${p.freeCancellationUntil}.`);
    } else if (p.policyText) {
      out.push(p.policyText);
    } else if (p.nonRefundable) {
      out.push("Non-refundable rate: 100% of the booking amount is charged on cancellation or no-show.");
    }
    p.rows.forEach((r) => {
      if (r?.policyText) out.push(String(r.policyText));
    });
    if (p.noShowFeeText) out.push(`No-show fee: ${p.noShowFeeText}.`);
    if (p.rows.length || p.freeCancellationUntil) {
      out.push(`All dates and times are in ${p.policyTimezone} (Indian Standard Time).`);
    }
    return out;
  };
  if (grnIsBundledSelection(rates)) {
    const out = [];
    if (rates.length > 1) {
      out.push(`The cancellation policy below applies to all ${rates.length} rooms (bundled rate).`);
    }
    return [...new Set([...out, ...linesFor(rates[0])])];
  }
  return rates.flatMap((rate, i) => {
    const label = `Room ${i + 1}${rate?.roomCategory ? ` (${rate.roomCategory})` : ""}`;
    return linesFor(rate).map((l) => `${label}: ${l}`);
  });
};

/**
 * Format a Date as the LocalDateTime string the backend payload expects: the
 * day at 00:00, or RateHawk's exact UAE time ("2026-12-20T04:00:00").
 */
const toDeadlinePayloadString = (d) => {
  if (!d) return null;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  if (isExactDeadline(d)) {
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${year}-${month}-${day}T${hh}:${mm}:00`;
  }
  return `${year}-${month}-${day}T00:00:00`;
};

/**
 * May this booking be offered as "Hold Room and Pay Later"?
 *
 * True only for a hold-capable supplier whose selected rates still have a
 * free-cancellation deadline in the future. A missing deadline (every rate
 * non-refundable, or no cancellation policy at all) means there is no window
 * to hold inside, so the picker stays hidden and the flow is untouched.
 *
 * The backend re-checks this before sending anything to the supplier, so a
 * stale page cannot create a hold outside the window.
 */
export const isHoldEligible = (bookingData) => {
  const apiId = Number(bookingData?.payload?.apiId);
  if (!HOLD_CAPABLE_API_IDS.has(apiId)) return false;
  return holdWindowOpen(bookingData);
};

/**
 * Is the selected rates' free-cancellation window still open? Today in the
 * UAE on or before the deadline day (free until 11:59 PM UAE), on a rate that
 * is not non-refundable. The one hold rule for every supplier, ATHARVA
 * included: once the window has closed nobody can reconfirm in time, and the
 * deadline job cancels the hold on its next run.
 */
const holdWindowOpen = (bookingData) => {
  if (hasNonRefundableRate(bookingData?.selectedRate)) return false;
  const deadline = deriveDeadlineDate(bookingData?.selectedRate || []);
  if (!deadline) return false;
  return !isResolvedDeadlinePassed(deadline);
};

/** True when no selected room is "On Request". A rate with no status counts as available. */
const allRoomsAvailable = (selectedRates) =>
  Array.isArray(selectedRates) &&
  selectedRates.length > 0 &&
  selectedRates.every(
    (rate) => String(rate?.roomStatus || "").trim().toLowerCase() !== "on request",
  );

/**
 * Show the "Are you sure you want to continue with the booking?" picker?
 *
 * ATHARVA and hold-capable suppliers inside their free window get it as
 * before. Every other supplier gets it when all selected rooms are Available,
 * with "Book and Pay Now" as the only choice — that books and charges credit
 * straight away, which is what Confirm Booking already did for them.
 */
export const showsBookingModePicker = (bookingData) =>
  bookingData?.payload?.apiId === 3 ||
  isHoldEligible(bookingData) ||
  allRoomsAvailable(bookingData?.selectedRate);

/**
 * Offer "Hold Room and Pay Later" in the picker? Only for ATHARVA (its own
 * supplier hold) and hold-capable suppliers, and only while the free-
 * cancellation window is open — never on a non-refundable rate. ATHARVA
 * used to skip the window check, so a hold could be taken after the deadline
 * and was auto-cancelled within minutes.
 */
export const offersHoldOption = (bookingData) =>
  (bookingData?.payload?.apiId === 3 || isHoldEligible(bookingData)) &&
  holdWindowOpen(bookingData);

// Where to land after a successful booking. Last Minute supplier bookings
// (payload.lastMinuteBooking, set by LastMinuteBookingPage) are tagged
// LAST_MINUTE server-side, so they belong on the Last Minute booking list. Long
// Stay supplier bookings (payload.longStayBooking, set by LongStaySearch) are
// tagged LONG_STAY and belong on the Long Stay booking list. Day Stay supplier
// bookings (payload.dayStayBooking, set by DayStaySearch) are tagged DAY_STAY
// and belong on the Day Stay booking list.
const postBookingListPath = (isLastMinute, isLongStay = false, isDayStay = false) => {
  if (isLastMinute) return "/booking-details/last-minute-booking-list";
  if (isLongStay) return "/booking-details/long-stay-booking-list";
  if (isDayStay) return "/booking-details/day-stay-booking-list";
  return "/booking-details/hotel-booking-list";
};

// The CC Avenue return path runs before bookingData state is restored, so it
// reads the flag from the sessionStorage copy, which survives the round trip.
const storedBookingIsLastMinute = () => {
  try {
    const stored = JSON.parse(sessionStorage.getItem("bookingData") || "null");
    return stored?.payload?.lastMinuteBooking === true;
  } catch (_) {
    return false;
  }
};

const storedBookingIsLongStay = () => {
  try {
    const stored = JSON.parse(sessionStorage.getItem("bookingData") || "null");
    return stored?.payload?.longStayBooking === true;
  } catch (_) {
    return false;
  }
};

const storedBookingIsDayStay = () => {
  try {
    const stored = JSON.parse(sessionStorage.getItem("bookingData") || "null");
    return stored?.payload?.dayStayBooking === true;
  } catch (_) {
    return false;
  }
};

/**
 * API booking page — visual shell restyled to match the Inhouse
 * HotelBookingPage (two-column sticky layout, .hbp-* classes,
 * pink guest-details-accordion, red primary buttons, confirm-booking-modal
 * dialog). All business logic — sessionStorage.bookingData shape,
 * /api/hotel-booking/create payload, employee dropdown, credit-check
 * gate, form validation rules — is preserved verbatim.
 */
const ApiBookingPageForHotels = () => {
  const navigate = useNavigate();
  // useLocation drives the CC Avenue resume effect. CC Avenue's redirect
  // back from its hosted page carries the outcome in the URL query string
  // (React Router `state` never survives the cross-origin round trip) —
  // the backend appends ?ccavenueOrderId= when it 302s the browser back to
  // us. location.search is watched by the return-handling effect below to
  // finalize the paid-for booking; the effect also strips the resume signal
  // from history so reloads don't re-trigger the create.
  const location = useLocation();

  const activeUserRole = sessionStorage.getItem("currentActiveRole");

  const [bookingData, setBookingData] = useState(null);
  const [rooms, setRooms] = useState([]);
  // Lead-guest selector — mirrors HotelBookingPage's pattern of picking
  // the primary guest via a radio in the Guest Details grid instead of a
  // duplicate Primary Guest Details card. Defaults to Room 1 / Guest 0
  // so a booking with no explicit pick still resolves to a lead.
  const [leadIndex, setLeadIndex] = useState({ roomIdx: 0, guestIdx: 0 });
  const [validationErrors, setValidationErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingPayload, setPendingPayload] = useState(null);
  // Duplicate-booking modal — shown when the backend surfaces
  // status="DUPLICATE" (GRN's error code 6000). GRN detects the duplicate
  // on its side; we just render a clean modal so the operator knows the
  // booking already exists and doesn't retry blindly.
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [duplicateMessage, setDuplicateMessage] = useState("");
  // Policy consent modal — shown first when the operator clicks Confirm
  // Booking. Cancellation policies come from the search-time rate object
  // (API-side hotels don't expose a /policies endpoint). Only after
  // "I have read and accept" is checked does the on-page Confirm route
  // through to handleSubmit → booking summary modal → actual POST.
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  // Special Requests — now a chip-checkbox array matching Inhouse
  // (see SPECIAL_REQUEST_OPTIONS above). Backend accepts arrays for
  // this key (@JsonFormat ACCEPT_SINGLE_VALUE_AS_ARRAY on the DTO).
  const [specialRequests, setSpecialRequests] = useState([]);
  // Admin-only free-text tag rendered above the chip grid; matches
  // Inhouse's "Booking Done For" field.
  const [bookingDoneFor, setBookingDoneFor] = useState("");
  // Payment Mode picker + inputs for its 3-scenario availability logic.
  // Same UX Inhouse HotelBookingPage exposes.
  const [paymentMode, setPaymentMode] = useState("CREDITLIMIT");
  const [agentAvailableBalance, setAgentAvailableBalance] = useState(null);
  const [agentCardPaymentEnabled, setAgentCardPaymentEnabled] = useState(false);
  // Registered country of the booking agent (countryName from
  // GET /api/agent/{id}). Drives the ATHARVA PAN gate — PAN is only
  // collected for agents registered in India, never for e.g. UAE agents.
  const [agentCountryName, setAgentCountryName] = useState("");

  // Insufficient-credit → online-payment flow (RATEHAWK only, per the
  // original design). The declarations for showInsufficientModal,
  // showGatewayModal, insufficientAmount and selectedGateway now live in
  // the merged block below (see "Online-payment flow" a few lines down),
  // which also adds showNoPaymentPathModal and isFinalizingPayment for the
  // Inhouse three-modal chain. Non-RateHawk suppliers still go through the
  // existing toast-and-abort branch — no behaviour change for
  // IWTX/X3/Inhouse/Atharva/Jumeirah/etc.

  // ATHARVA-only booking-mode picker. Starts unset so neither radio
  // is pre-selected on page load — the operator must explicitly
  // choose "Book and Pay Now" or "Hold Room and Pay Later" before
  // Confirm Booking is allowed to proceed. openPolicyConsent below
  // enforces the pick with a toast + inline error for apiId===3.
  const [bookingConfirmation, setBookingConfirmation] = useState(null);

  // ATHARVA-only PAN inputs (apiId===3 + Indian-national primary guest).
  // Atharva §6.1 flags PAN as MANDATORY for Indian nationals booking a hotel
  // outside India — omitting it makes HCreateBooking reject with error 3006
  // ("Invalid PAN details") and returns no APIRefNo, which the operator sees
  // as an opaque failure. The two inputs render below in an Atharva-gated
  // card; other suppliers (IWTX/X3/Inhouse/Jumeirah/Ratehawk/Darina) never
  // see this card and ignore the fields on the payload.
  const [panCardNo, setPanCardNo] = useState("");
  // Default to "2" (Personal) — the correct choice for an individual traveller
  // per the vendor's PANCardType enum. Corporate/Trust/etc. can be picked in
  // the dropdown if the booking is on behalf of an entity.
  const [panCardType, setPanCardType] = useState("2");
  // GRN-optional PAN Company Name — forwarded to holder.pan_company_name
  // for corporate PANs. Only rendered when the selected rate is GRN AND
  // panRequired=true. Left empty for personal PANs (no impact on GRN).
  const [panCompanyName, setPanCompanyName] = useState("");

  // RATEHAWK (apiId=14): primary-guest email + phone are required by the
  // /hotel/order/booking/finish/ call — RateHawk rejects with a generic
  // "invalid_params" otherwise. The FE otherwise never collects them (line
  // 675/676 hardcode ""), so capture them here on a gated card. Same shape
  // as the ATHARVA PAN gate above so all supplier-specific inputs follow
  // one pattern.
  const [ratehawkEmail, setRatehawkEmail] = useState("");
  const [ratehawkPhone, setRatehawkPhone] = useState("");

  // ── Online-payment flow (fires when the agent's credit is short) ──
  // Same three-modal chain Inhouse HotelBookingPage exposes:
  //   1. showNoPaymentPathModal — no credit AND Card mode disabled for the
  //      agent → booking is blocked, informational modal only.
  //   2. showInsufficientModal  — no credit but Card mode enabled → "Online
  //      Payment Required" with Pay/Cancel; Pay opens the gateway picker.
  //   3. showGatewayModal       — pick a gateway (currently only CC Avenue)
  //      → navigate to /payment/ccavenue-redirect which posts to
  //      /api/payment/ccavenue/initiate and hands off to CC Avenue's
  //      hosted billing page.
  const [showInsufficientModal, setShowInsufficientModal] = useState(false);
  const [showGatewayModal, setShowGatewayModal] = useState(false);
  const [insufficientAmount, setInsufficientAmount] = useState(0);
  const [showNoPaymentPathModal, setShowNoPaymentPathModal] = useState(false);
  const [selectedGateway, setSelectedGateway] = useState("");
  // True only while the post-CC-Avenue /finalize call is in flight. Drives
  // the full-screen "Booking in progress — do not close" overlay and the
  // beforeunload guard so the operator can't navigate away while the
  // backend is still creating the paid-for booking.
  const [isFinalizingPayment, setIsFinalizingPayment] = useState(false);

  // In-flight guard for Atharva HPreBooking — prevents a double POST to
  // /api/hotel-booking/atharva/prebook when the operator clicks "Confirm
  // Booking" twice in quick succession or React re-invokes the click
  // handler under StrictMode. Without this guard, both invocations of
  // ensureAtharvaPrebook see stale `bookingData` (with atharvaPrebooked
  // still false because the first prebook's setBookingData hasn't
  // flushed yet) and both fire HPreBooking, consuming two sets of
  // single-use tokens against the same rate — the "prebooking called
  // twice" symptom in the certification log. A ref (not state) is used
  // so the guard flips synchronously without waiting for a re-render.
  const atharvaPrebookInFlightRef = useRef(false);

  // ─────────────────────────── effects ────────────────────────────────
  useEffect(() => {
    const storedData = sessionStorage.getItem("bookingData");
    if (storedData) {
      const parsedData = JSON.parse(storedData);

      // Diagnostic: dump the exact bookingData handed off from
      // /api-room-list so we can see whether Darina-specific fields
      // (deadlineDate, cancellationPolicies, apiId) survive the transfer.
      // Grouped for readability — collapse "BookingPage: incoming data"
      // in DevTools console.
      // eslint-disable-next-line no-console
      console.groupCollapsed(
        "%cBookingPage: incoming data from /api-room-list",
        "color:#0d6efd;font-weight:bold",
      );
      // eslint-disable-next-line no-console
      console.log("bookingData (full):", parsedData);
      // eslint-disable-next-line no-console
      console.log("bookingData.payload.apiId:", parsedData?.payload?.apiId,
        "typeof:", typeof parsedData?.payload?.apiId);
      // eslint-disable-next-line no-console
      console.log(
        "bookingData.selectedRate (per slot deadline + cancellation):",
        (parsedData?.selectedRate || []).map((slot, i) => ({
          index: i,
          roomCategory: slot?.roomCategory,
          mealPlan: slot?.mealPlan,
          deadlineDate: slot?.deadlineDate,
          nonRefundable: slot?.nonRefundable,
          cancellationPolicy_count:
            Array.isArray(slot?.cancellationPolicy)
              ? slot.cancellationPolicy.length
              : slot?.cancellationPolicy
                ? 1
                : 0,
          cancellationPolicy_first: Array.isArray(slot?.cancellationPolicy)
            ? slot.cancellationPolicy[0]
            : slot?.cancellationPolicy,
        })),
      );
      // eslint-disable-next-line no-console
      console.groupEnd();

      setBookingData(parsedData);

      const initialRooms = parsedData.payload.rooms.map((room) => ({
        ...room,
        guests: Array.from({ length: room.adults + room.children }, (_, i) => ({
          salutation: "",
          firstName: "",
          middleName: "",
          lastName: "",
          gender: "",
          isChild: i >= room.adults,
        })),
      }));
      setRooms(initialRooms);
    }
  }, []);

  // ───────────────── agent credit + card-enabled fetches ──────────────
  // Same two endpoints Inhouse HotelBookingPage hits so the Payment
  // Mode picker exposes identical options. Both are read-only GETs —
  // no side effect on any other flow.
  useEffect(() => {
    const aId = bookingData?.payload?.agentId;
    if (!aId) return;
    let cancelled = false;
    axiosInstance
      .get(`/api/agent-credit-limit/agent/${aId}`)
      .then((res) => {
        if (cancelled) return;
        // Prefer the combined effective figure (regular credit + any
        // active Temporary Credit Limit) — matches Inhouse.
        setAgentAvailableBalance(
          res?.data?.effectiveAvailableCreditLimit ??
            res?.data?.availableCreditLimit ??
            null,
        );
      })
      .catch(() => {
        if (!cancelled) setAgentAvailableBalance(null);
      });
    return () => {
      cancelled = true;
    };
  }, [bookingData]);

  useEffect(() => {
    const aId = bookingData?.payload?.agentId;
    if (!aId) return;
    let cancelled = false;
    axiosInstance
      .get(`/api/agent/${aId}`)
      .then((res) => {
        if (cancelled) return;
        setAgentCardPaymentEnabled(!!res?.data?.cardPaymentEnabled);
        setAgentCountryName(res?.data?.countryName || "");
        // RateHawk (apiId=14) needs user.email / user.phone on
        // booking/finish/. Instead of asking the operator to retype them,
        // seed the payload from the chosen agent's registration record —
        // personalEmail + mobileNumber are @NotBlank on the agent DTO, so
        // they're always populated for a valid agent.
        setRatehawkEmail(res?.data?.personalEmail || "");
        setRatehawkPhone(res?.data?.mobileNumber || "");
      })
      .catch(() => {
        if (!cancelled) setAgentCardPaymentEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bookingData]);

  // ── CC Avenue return handling (RATEHAWK insufficient-credit flow) ──
  //   Mirrors Inhouse HotelBookingPage.jsx's resume effect. CC Avenue's
  //   redirect is a real browser navigation away to their domain and back
  //   (via the backend's /api/payment/ccavenue/response redirect) — React
  //   Router state doesn't survive the round trip, so the backend appends
  //   the outcome as a ?ccavenueOrderId=&ccavenueStatus= query string when
  //   it 302s the browser back here. The status query param is only a hint;
  //   before finalising anything we re-verify it against
  //   GET /api/payment/ccavenue/status/{orderId}, which reflects what the
  //   backend actually decrypted from CC Avenue, so a tampered/stale URL
  //   can't force a booking through. We then:
  //     1. Strip the resume signal from history so a reload doesn't retry
  //     2. Re-verify the payment status server-side (a tampered URL is
  //        rejected)
  //     3. Ask the backend to finalize via /api/payment/ccavenue/finalize —
  //        it replays the payload it stored at /initiate. The browser never
  //        posts a paid booking to /api/hotel-booking/create itself.
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const ccavenueOrderId = searchParams.get("ccavenueOrderId");
    const ccavenueStatus = searchParams.get("ccavenueStatus");
    if (!ccavenueOrderId) return;

    // Strip the resume signal from history right away so remounts /
    // reloads don't re-trigger. Do it before the async work so a fast
    // re-render can't race the effect.
    navigate(location.pathname, { replace: true, state: {} });

    // ── Backend-owned finalize ──
    // Real CC Avenue path — the backend owns the payload and the create
    // call. We just ask it to finalize. Idempotent: a second call for
    // the same orderId returns the already-created booking, so a
    // StrictMode double-fire or an operator refresh cannot double-book.
    const finalizeAfterCCAvenue = async () => {
      try {
        setIsFinalizingPayment(true);
        setIsSubmitting(true);
        // Finalize replays the supplier booking, so it waits as long as a
        // booking does (config/apiTimeouts), not the 30 s client default.
        const response = await axiosInstance.post(
          `/api/payment/ccavenue/finalize/${orderIdPathSegment(ccavenueOrderId)}`,
          null,
          { timeout: SUPPLIER_BOOKING_TIMEOUT_MS },
        );
        const bookingResponse = response.data;
        const statusUpper = String(bookingResponse?.status || "").toUpperCase();
        const isSuccess =
          (statusUpper === "CONFIRMED" ||
            statusUpper === "RECONFIRMED" ||
            statusUpper === "NOT CONFIRMED" ||
            statusUpper === "ON REQUEST") &&
          bookingResponse?.bookingId &&
          bookingResponse.bookingId != 0;
        if (isSuccess) {
          toast.success(
            hideSupplierName(bookingResponse.message) ||
              "Booking created after payment.",
          );
          setShowConfirmModal(false);
          navigate(
            postBookingListPath(
              storedBookingIsLastMinute(),
              storedBookingIsLongStay(),
              storedBookingIsDayStay(),
            ),
          );
        } else {
          const beMsg = (bookingResponse && bookingResponse.message) || null;
          toast.error(
            hideSupplierName(beMsg) ||
              "Payment succeeded but booking could not be created. Please contact support with your payment reference.",
          );
        }
      } catch (err) {
        const beMsg =
          err?.response?.data?.message || err?.response?.data?.error || null;
        console.error("Post-payment finalize failed:", err);
        toast.error(
          hideSupplierName(beMsg) ||
            "Payment succeeded but booking could not be created. Please contact support with your payment reference.",
        );
      } finally {
        setIsSubmitting(false);
        setIsFinalizingPayment(false);
      }
    };

    (async () => {
      // Confirm the payment with the backend first. A "verifying" return
      // (bank said paid, CC Avenue's status API not yet) is waited for
      // instead of being shown as "Payment was not completed".
      // Buttons stay disabled while the payment is being verified.
      setIsSubmitting(true);
      const outcome = await confirmCCAvenuePayment(
        ccavenueOrderId,
        ccavenueStatus,
      );
      if (outcome !== CCAVENUE_OUTCOME.PAID) {
        setIsSubmitting(false);
        return;
      }
      finalizeAfterCCAvenue();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // Warn on close / navigate-away while the paid-for booking is still
  // being created server-side. Only attached during that window so it
  // never fires on the normal flow. The browser only respects this if
  // the user has interacted with the page in this session (which they
  // certainly have — they just came back from paying).
  useEffect(() => {
    if (!isFinalizingPayment) return;
    const beforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [isFinalizingPayment]);

  // ─────────────────────────── handlers ───────────────────────────────
  const handleSpecialRequestToggle = (request) => {
    setSpecialRequests((prev) =>
      prev.includes(request)
        ? prev.filter((r) => r !== request)
        : [...prev, request],
    );
  };

  const handleGuestChange = (roomIndex, guestIndex, field, value) => {
    setRooms((prevRooms) => {
      const updatedRooms = [...prevRooms];
      updatedRooms[roomIndex].guests[guestIndex][field] = value;
      return updatedRooms;
    });

    const guestKey = `room_${roomIndex}_guest_${guestIndex}_${field}`;
    if (validationErrors[guestKey]) {
      setValidationErrors((prev) => {
        const updated = { ...prev };
        delete updated[guestKey];
        return updated;
      });
    }
  };

  const getRefundStatusBadge = (refundStatus) => {
    switch (refundStatus) {
      case "FLEXIBLE":
        return <Badge bg="success">Flexible</Badge>;
      case "NON REFUNDABLE":
        return <Badge bg="danger">Non Refundable</Badge>;
      default:
        return <Badge bg="secondary">{refundStatus}</Badge>;
    }
  };

  // ATHARVA-only helper: is this an Indian-national booking that needs a PAN?
  // Matches the same ISO alias set the backend uses (isIndianNational in
  // AtharvaHotelBookingService) so FE + BE agree on who the PAN gate applies
  // to. The nationality is stamped by the search page into
  // bookingData.payload.nationality — we don't peek at per-guest values.
  // PAN is only asked when the booking agent is registered in India
  // (isIndianAgent in AtharvaHotelBookingService) — agents registered in
  // any other country (e.g. UAE) never see the PAN card.
  const requiresAtharvaPan = () => {
    if (!bookingData) return false;
    if (Number(bookingData?.payload?.apiId) !== 3) return false;
    if (String(agentCountryName || "").trim().toUpperCase() !== "INDIA") return false;
    const n = String(bookingData?.payload?.nationality || "").trim().toUpperCase();
    return n === "IN" || n === "IND" || n === "INDIA";
  };

// RATEHAWK-only helper: does this booking need the primary-guest email +
// phone card? RateHawk's booking/finish/ call requires user.email and
// user.phone (rejects with "invalid_params" otherwise), and no other
// supplier on this page asks for them via the FE.
const requiresRatehawkContact = () => {
  if (!bookingData) return false;
  return Number(bookingData?.payload?.apiId) === 14;
};

// GRN-only PAN requirement: rate's pan_required=true (set from the recheck
// response and carried through on each selectedRate). Independent of the
// guest's nationality — GRN flags per-rate, not per-nationality. When true,
// the same PAN input card renders (shared with Atharva) and the payload
// sends holder.pan_number / pan_company_name. Any selectedRate having the
// flag is sufficient — a mixed multi-room booking with even one
// pan_required rate needs PAN.
const requiresGrnPan = () => {
  if (!bookingData) return false;
  if (Number(bookingData?.payload?.apiId) !== 20) return false;
  const rates = bookingData?.selectedRate || [];
  return rates.some((r) => r?.panRequired === true);
};

// Unified PAN-required check that either supplier can trigger. Kept as a
// helper so the PAN input card, validation, and payload builder all share
// one truth source and can't drift.
const requiresPan = () => requiresAtharvaPan() || requiresGrnPan();
  const validateForm = () => {
    const errors = {};
    let hasErrors = false;

    // Per-guest validation only — IWTX / IOL-X mandatory fields per
    // docs.iol-x.com are Title, PassengerType (derived), Age (derived),
    // FirstName, LastName, Nationality (from search), Gender. No email
    // / phone / agent LPO required by vendor OR by our backend's
    // PrimaryGuestRequest DTO (@NotBlank only on salutation/first/last).
    rooms.forEach((room, roomIndex) => {
      room.guests.forEach((guest, guestIndex) => {
        const guestKey = `room_${roomIndex}_guest_${guestIndex}`;
        if (!guest.salutation || guest.salutation.trim() === "") {
          errors[`${guestKey}_salutation`] = "Salutation is required";
          hasErrors = true;
        }
        if (!guest.firstName || guest.firstName.trim() === "") {
          errors[`${guestKey}_firstName`] = "First Name is required";
          hasErrors = true;
        }
        if (!guest.lastName || guest.lastName.trim() === "") {
          errors[`${guestKey}_lastName`] = "Last Name is required";
          hasErrors = true;
        }
        if (!guest.gender || guest.gender.trim() === "") {
          errors[`${guestKey}_gender`] = "Gender is required";
          hasErrors = true;
        }
      });
    });

    // PAN mandatory when either supplier requires it:
    //   • ATHARVA (apiId=3) + Indian primary guest — vendor rejects
    //     HCreateBooking with error 3006 otherwise.
    //   • GRN (apiId=20) + rate.pan_required=true — GRN rejects the
    //     create-booking call and returns an error envelope.
    // Length-only check (10 chars) — strict ABCDE1234F format is not
    // enforced here per product decision. PAN Card Type is Atharva-only
    // so it's still gated on requiresAtharvaPan().
    if (requiresPan()) {
      const trimmed = (panCardNo || "").trim().toUpperCase();
      if (!trimmed) {
        // Shown in the error toast as well: no supplier name for any login.
        errors.panCardNo = requiresAtharvaPan()
          ? "PAN Card No is required (Indian primary guest)."
          : "PAN Card No is required (this rate mandates PAN on the holder).";
        hasErrors = true;
      } else if (trimmed.length !== 10) {
        errors.panCardNo = "PAN must be 10 characters.";
        hasErrors = true;
      }
      if (requiresAtharvaPan() && !panCardType) {
        errors.panCardType = "PAN Card Type is required.";
        hasErrors = true;
      }
    }

    // RATEHAWK (apiId=14): primary-guest email + phone are mandatory —
    // vendor rejects /hotel/order/booking/finish/ with "invalid_params"
    // when they're missing. Values come from the chosen agent's
    // registration record (not from an input on this page), so if either
    // is blank/malformed the fix is to update the agent, not the booking
    // form. Format checks are lenient — enough to catch typos.
    // A Supplier login has no agent, and its booking is never sent.
    if (requiresRatehawkContact() && !isSupplierLogin()) {
      const emailTrim = (ratehawkEmail || "").trim();
      if (!emailTrim) {
        errors.ratehawkEmail =
          "Selected agent has no email on file — update the agent's Personal Email before booking.";
        hasErrors = true;
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
        errors.ratehawkEmail =
          "Selected agent's Personal Email is invalid — please correct it on the agent record.";
        hasErrors = true;
      }
      const phoneTrim = (ratehawkPhone || "").trim();
      if (!phoneTrim) {
        errors.ratehawkPhone =
          "Selected agent has no mobile number on file — update the agent's Mobile Number before booking.";
        hasErrors = true;
      } else if (phoneTrim.replace(/\D/g, "").length < 7) {
        errors.ratehawkPhone =
          "Selected agent's Mobile Number is invalid — please correct it on the agent record.";
        hasErrors = true;
      }
    }

    // "Hold Room and Pay Later" is hidden for non-refundable rates, but a
    // pick made before the Atharva late prebook refreshed the policies
    // could still be set — reject it here so both openPolicyConsent and
    // handleSubmit (which runs after that prebook) catch it.
    if (
      bookingConfirmation === "Hold & Book Later" &&
      hasNonRefundableRate(bookingData?.selectedRate)
    ) {
      errors.bookingMode =
        "Hold Room and Pay Later is not available for non-refundable rates. Please choose Book and Pay Now.";
      hasErrors = true;
    } else if (
      bookingConfirmation === "Hold & Book Later" &&
      !offersHoldOption(bookingData)
    ) {
      // Same for a hold picked while the window was open that has since
      // closed (the page stayed open past the deadline day, or the Atharva
      // late prebook moved the deadline).
      errors.bookingMode =
        "This rate's free-cancellation deadline has passed, so it cannot be held. Please choose Book and Pay Now.";
      hasErrors = true;
    }

    return { errors, hasErrors };
  };

  /**
   * ATHARVA-only: ensure fresh HPreBooking keys + cancellation policies
   * are on bookingData.selectedRate before we render the policy modal.
   * Runs when the operator skipped the Cancellation Policies modal in
   * /api-room-list (atharvaPrebooked=false). Mutates the in-memory
   * bookingData so both the policy modal and the eventual /create
   * payload pick up the fresh tokens transparently. Returns true when
   * safe to proceed, false when the vendor rejected the prebook.
   */
  const ensureAtharvaPrebook = async () => {
    if (!bookingData) return false;
    const isAtharva = String(bookingData?.payload?.apiId || "") === "3";
    if (!isAtharva) return true;
    const selectedRates = bookingData.selectedRate || [];
    const firstRate = selectedRates[0] || {};
    const isMultiRoom = selectedRates.length > 1;

    // Multi-room: enforce all selected rates share the same search-time
    // HKey/vendor. Atharva's HPreBooking accepts ONE HKey for the whole
    // call; every per-room RateKey must belong to that HKey's VendorList.
    // Mixing rates across vendors is what returns "1005: Invalid RateKey".
    // Surface the mismatch here so the operator gets an actionable
    // message instead of a supplier error code they can't decode.
    if (isMultiRoom) {
      const hKeys = selectedRates
        .map((r) => r?.atharvaSearchHKey || r?.atharvaHKey)
        .filter(Boolean);
      const uniqueHKeys = [...new Set(hKeys)];
      if (uniqueHKeys.length > 1) {
        toast.error(
          "Multi-room bookings on this rate require all rooms to be selected from the same rate group. Please go back and reselect rates that appear under the same vendor.",
        );
        return false;
      }
    }

    // Single-room fast path — the operator already prebooked via the
    // Cancellation Policies modal, so `bookingData.selectedRate[0]`
    // carries fresh tokenId/hKey/rateKey and running prebook again would
    // just invalidate them. Multi-room ALWAYS re-prebooks (below) with
    // search-time keys so every room's rateKey lives under the same fresh
    // HKey.
    if (!isMultiRoom && firstRate.atharvaPrebooked) return true;

    // In-flight de-dupe — a concurrent Confirm click (rapid re-tap,
    // StrictMode double-invoke) would otherwise fire a second
    // /atharva/prebook request against the SAME search-time tokens.
    // Both would race, each consuming a set of single-use tokens at
    // the vendor and producing the "prebook called twice" line in the
    // certification log. Flip the ref synchronously and refuse the
    // second call until the first finishes (the caller in
    // openPolicyConsent treats false as "abort the modal opening",
    // which is what we want — the first prebook's success path will
    // open the modal itself).
    if (atharvaPrebookInFlightRef.current) {
      return false;
    }
    atharvaPrebookInFlightRef.current = true;

    // Always use SEARCH-time tokens for the prebook payload — per-room
    // `atharva*` fields might have been overwritten with fresh keys from
    // a partial modal-prebook (Room 1 opened, Room 2 not) and mixing
    // fresh + search values across rooms trips 1005. `atharvaSearch*`
    // fields hold the untouched HSearchByHotelCode_V2 values.
    try {
      const preReq = {
        agentId: bookingData.payload.agentId
          ? String(bookingData.payload.agentId)
          : null,
        cityId: bookingData.payload?.cityId || null,
        nationalityId: bookingData.payload?.nationalityId || null,
        nationality: bookingData.payload?.nationality || null,
        checkInDate: bookingData.payload?.checkInDate,
        checkOutDate: bookingData.payload?.checkOutDate,
        hotelCode:
          selectedRates[0]?.hotelCode ||
          bookingData.payload?.hotelCode ||
          "",
        tokenId: firstRate.atharvaSearchTokenId || firstRate.atharvaTokenId,
        hKey: firstRate.atharvaSearchHKey || firstRate.atharvaHKey,
        rooms: (rooms.length ? rooms : bookingData.payload?.rooms || []).map(
          (room, i) => {
            const rate = selectedRates[i] || firstRate;
            return {
              roomSrNo: i + 1,
              noOfAdult: room.adults,
              noOfChild: room.children || 0,
              childAges: room.childAges || [],
              rateKey:
                rate.atharvaSearchRateKey || rate.atharvaRateKey || null,
            };
          },
        ),
      };
      // One Atharva call, allowed 180 s like every supplier call.
      const resp = await axiosInstance.post(
        "/api/hotel-booking/rate-check/3",
        preReq,
        { timeout: SUPPLIER_SEARCH_TIMEOUT_MS },
      );
      const data = resp?.data;
      if (!data || data.success === false) {
        toast.error(
          hideSupplierName(data?.message) ||
            "Prebook failed — rate may no longer be available. Please repeat the search.",
        );
        return false;
      }
      const freshRooms = Array.isArray(data.rooms) ? data.rooms : [];
      // The prebook decides. Tell the operator if it differs from what the room
      // list showed.
      if (
        data.refundTerms?.label &&
        data.refundTerms.label !== labelOfRate(bookingData.selectedRate[0])
      ) {
        toast(
          `The supplier's cancellation terms were confirmed: this rate is ${refundLabelText(data.refundTerms.label)}.`,
        );
      }
      const patched = bookingData.selectedRate.map((r, i) => {
        const match =
          freshRooms.find((pr) => (pr.roomSrNo ?? null) === i + 1) ||
          freshRooms[i];
        return {
          ...r,
          atharvaTokenId: data.tokenId || r.atharvaTokenId,
          atharvaHKey: data.hKey || r.atharvaHKey,
          atharvaRateKey: match?.rateKey || r.atharvaRateKey,
          atharvaPrebooked: true,
          nonRefundable: data.nonRefundable ?? r.nonRefundable,
          refundTerms: data.refundTerms ?? r.refundTerms,
          cancellationPolicy:
            (data.cancellationPolicies?.length && data.cancellationPolicies) ||
            r.cancellationPolicy,
          // Capture the HPreBooking-response echoes so /api/hotel-booking/create
          // can forward them as atharvaExpectedAmount / atharvaWithinTimeLimit /
          // atharvaPackageRate. The BE uses these for ExpectedAmount cost
          // verification (docs 6.1) — a mismatch triggers error 3002.
          atharvaExpectedAmount:
            data.amountWithoutMarkup ?? data.amount ?? r.atharvaExpectedAmount ?? null,
          atharvaWithinTimeLimit:
            data.withinTimeLimit ?? r.atharvaWithinTimeLimit ?? null,
          atharvaPackageRate:
            data.packageRate ?? r.atharvaPackageRate ?? null,
        };
      });
      setBookingData({ ...bookingData, selectedRate: patched });
      return true;
    } catch (err) {
      const backendMsg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        "Prebook request failed";
      toast.error(hideSupplierName(backendMsg));
      return false;
    } finally {
      // Always release the in-flight flag — whether the prebook
      // succeeded, failed, or threw — so a legitimate retry (operator
      // dismisses the toast and clicks Confirm again) is allowed to
      // fire a fresh HPreBooking against the same search-time tokens.
      atharvaPrebookInFlightRef.current = false;
    }
  };

  /**
   * Step 1 of the confirm flow — validate the form, then show the Policy
   * consent modal. On Proceed the consent modal calls handleSubmit()
   * which builds the payload and opens the booking-summary modal. Mirrors
   * Inhouse HotelBookingPage's openPolicyConsent.
   */
  const openPolicyConsent = async (e) => {
    if (e && e.preventDefault) e.preventDefault();

    if (noPaymentPathAvailable) {
      toast.error(
        "Booking cannot be completed — no payment method available for this agent.",
      );
      return;
    }

    const { errors, hasErrors } = validateForm();

    // Whenever the booking-mode picker is on screen (see
    // showsBookingModePicker) the operator MUST answer it before we open the
    // policy modal. Merges into the same validationErrors bag as the
    // guest-detail errors so a single toast covers both cases. Suppliers
    // without a picker (On Request rooms) submit exactly as before.
    if (
      showsBookingModePicker(bookingData) &&
      bookingConfirmation !== "Book & Voucher" &&
      bookingConfirmation !== "Hold & Book Later"
    ) {
      errors.bookingMode = offersHoldOption(bookingData)
        ? "Please select a booking mode: Book and Pay Now or Hold Room and Pay Later."
        : "Please select Book and Pay Now to continue.";
    }

    if (hasErrors || errors.bookingMode) {
      setValidationErrors(errors);
      // Priority order for the shared toast: supplier-specific gates first
      // (Atharva PAN, RateHawk contact) since they'd otherwise surface as
      // cryptic upstream failures, then booking-mode gate, then generic.
      toast.error(
        errors.panCardNo ||
          errors.panCardType ||
          errors.ratehawkEmail ||
          errors.ratehawkPhone ||
          errors.bookingMode ||
          "Please fill in all required fields correctly.",
      );
      return;
    }
    setValidationErrors({});

    // Late Atharva prebook — the modal has to render the vendor's
    // policies, so we fetch them here (only when /api-room-list skipped
    // it). Gate the modal on prebook success so the operator never sees
    // an empty policies list after a silent failure.
    setIsSubmitting(true);
    try {
      const ok = await ensureAtharvaPrebook();
      if (!ok) return;
    } finally {
      setIsSubmitting(false);
    }

    setPolicyAccepted(false);
    setShowPolicyModal(true);
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();

    const { errors, hasErrors } = validateForm();
    if (hasErrors) {
      setValidationErrors(errors);
      if (errors.bookingMode) toast.error(errors.bookingMode);
      return;
    }
    setValidationErrors({});

    try {
      setIsSubmitting(true);

      const cinStr = toLocalDateTime(bookingData.payload.checkInDate);
      const coutStr = toLocalDateTime(bookingData.payload.checkOutDate);
      const checkIn = new Date(cinStr);
      const checkOut = new Date(coutStr);
      const nights = Math.max(
        1,
        Math.round((checkOut - checkIn) / (1000 * 60 * 60 * 24)),
      );

      // Derive primaryGuest from the lead-selected guest (default: Room 1
      // / Guest 0). Only salutation / first / last are populated because
      // those are the only @NotBlank fields on the backend
      // PrimaryGuestRequest DTO; the rest are optional and left blank.
      const leadRoom = rooms[leadIndex.roomIdx] || rooms[0];
      const leadGuest =
        leadRoom?.guests?.[leadIndex.guestIdx] ||
        leadRoom?.guests?.[0] ||
        rooms[0]?.guests?.[0] ||
        {};

      // ATHARVA (apiId 3): the create-booking endpoint requires the
      // session TokenId + vendor HKey stamped at the top level. Every
      // room in a single hotel search shares the same pair, so it's safe
      // to lift them from the first rate. Left null for other suppliers.
      // Fresh HPreBooking keys are already stamped on selectedRate by
      // ensureAtharvaPrebook() (either from /api-room-list's policies-modal
      // fetch or from openPolicyConsent's late-prebook step) — nothing to
      // do here.
      const firstRate = bookingData.selectedRate[0] || {};

      const payload = {
        agentId: bookingData.payload.agentId || null,
        apiId: bookingData.payload.apiId || null,
        hotelId: bookingData.selectedRate[0]?.hotelId || "",
        hotelCode:
          bookingData.selectedRate[0]?.hotelCode ||
          bookingData.payload?.hotelCode ||
          "",
        // ATHARVA carriers (harmless nulls for other suppliers).
        tokenId: firstRate.atharvaTokenId || null,
        hKey: firstRate.atharvaHKey || null,
        // ATHARVA HPreBooking-response echoes. The BE uses these on
        // HCreateBooking so ExpectedAmount matches the vendor's total on the
        // first try (no error 3002 / no double call), WithinTimeLimit drives
        // the RR vs KK gate correctly, and PackageRate triggers
        // AirlineName/AirlinePNR when the vendor tagged the rate as a package
        // (docs §5.3, §6.1). Null when no prebook has run yet — BE falls back
        // to legacy behaviour.
        atharvaExpectedAmount: firstRate.atharvaExpectedAmount ?? null,
        atharvaWithinTimeLimit: firstRate.atharvaWithinTimeLimit ?? null,
        atharvaPackageRate: firstRate.atharvaPackageRate ?? null,
        // ATHARVA_V2 (apiId 22): BookingKey / TokenId / agreed supplier amount
        // from /api/hotel-booking/rate-check/22, plus the search keys for a
        // fresh price check if the key expires. Null for every other supplier.
        atharvaV2:
          Number(bookingData?.payload?.apiId) === ATHARVA_V2_API_ID
            ? firstRate.atharvaV2 || null
            : null,
        cityId: bookingData.payload?.cityId || null,
        nationalityId: bookingData.payload?.nationalityId || null,
        hotelName: bookingData.hotelStaticData.hotelName,
        address: bookingData.hotelStaticData.address,
        starRating: bookingData.hotelStaticData.starRating,
        checkInDate: cinStr,
        checkOutDate: coutStr,
        nights: nights,
        // Employee is chosen on the hotel search page — ride the same
        // slot the Inhouse flow uses (bookingData.payload.employeeId).
        employeeId: bookingData.payload.employeeId || null,
        roomStatus: "Available",
        cancellationPolicy:
          Number(bookingData?.payload?.apiId) === 20
            ? // GRN: full policy lines (category, "Free cancellation until …
              // IST", windows, no-show fee) — per room for non-bundled rates.
              // The backend rebuilds the same lines from GRN's own rechecked
              // data when the rate is still cached; this is the fallback.
              buildGrnPolicyLines(bookingData.selectedRate)
            : // IWTX: the same plain words as the popup, worded to be read
              // later. Null for a rate without terms: its rows, as before.
              (Number(bookingData?.payload?.apiId) === 12 &&
                bookingPolicyLines(iwtxBookingTerms(bookingData))) || [
                ...new Set(
                  bookingData.selectedRate.flatMap((rate) =>
                    (rate.cancellationPolicy || []).map((p) => p.policyText),
                  ),
                ),
              ],
        // Same derivation the hold-eligibility gate uses — see
        // deriveDeadlineDate at the top of this file.
        deadlineDate: toDeadlinePayloadString(
          deriveDeadlineDate(bookingData.selectedRate),
        ),
        isBookandVoucher: bookingConfirmation === "Book & Voucher",
        primaryGuest: {
          salutation: leadGuest.salutation || "",
          firstName: leadGuest.firstName || "",
          middleName: "",
          lastName: leadGuest.lastName || "",
          // RateHawk (apiId=14) requires user.email / user.phone on
          // booking/finish/. Every other supplier ignores these fields, so
          // gate the values on the same helper that drives the UI card —
          // non-RateHawk payloads stay byte-for-byte identical to before.
          email: requiresRatehawkContact() ? (ratehawkEmail || "").trim() : "",
          phone: requiresRatehawkContact() ? (ratehawkPhone || "").trim() : "",
          passportNo: "",
          agentLpo: "",
          nativeCountry: bookingData.payload.nationality,
          // PAN carriers — populated when either Atharva (Indian primary
          // guest) or GRN (rate.pan_required=true) requires them. panCardNo
          // is the shared PAN number field forwarded to Atharva's PANCardNo
          // and GRN's holder.pan_number. panCardType is Atharva-only.
          // panCompanyName is GRN-only (optional, for corporate PANs).
          // When neither supplier requires PAN, the fields stay null so
          // non-PAN payloads are byte-for-byte identical to before.
          panCardNo: requiresPan()
            ? (panCardNo || "").trim().toUpperCase()
            : null,
          panCardType: requiresAtharvaPan() ? panCardType || "2" : null,
          panCompanyName: requiresGrnPan()
            ? (panCompanyName || "").trim() || null
            : null,
        },
        rooms: rooms.map((room, roomIndex) => {
          const rate = bookingData.selectedRate[roomIndex] || {};
          return {
            roomNo: roomIndex + 1,
            roomCategory: rate.roomCategory,
            mealPlan: rate.mealPlan,
            nonRefundable:
              rate.nonRefundable === true ||
              rate.nonRefundable === "true" ||
              rate.nonRefundable === "Y",
            refundTerms: rate.refundTerms || null,
            currency: rate.currency || "AED",
            rate: parseFloat(rate.rate || 0),
            rateWithoutMarkup: parseFloat(rate.rateWithoutMarkup || 0),
            adults: room.adults,
            children: room.children,
            childAges: room.childAges || [],
            // IWTX booking payload fields — forwarded from the search
            // response so IwtxHotelBookingService can build its JSON
            // BookHotel body. Null / omitted on non-IWTX flows.
            roomTypeCode: rate.roomTypeCode,
            mealPlanCode: rate.mealPlanCode,
            contractTokenId: rate.contractTokenId,
            // Per-room rate key. ATHARVA prefers the prebook-refreshed value;
            // GoGlobal (apiId 21) carries its HotelSearchCode here (set by the
            // valuation step as rate.hotelSearchCode) — GoGlobalHotelBookingService
            // reads rooms[].rateKey as the HotelSearchCode for BOOKING_INSERT.
            // Falls back to the search-time key so a room whose prebook was
            // skipped still round-trips. Ignored by suppliers that don't use it
            // (RoomBookingRequest.rateKey is @Nullable).
            rateKey:
              rate.atharvaRateKey ||
              rate.hotelSearchCode ||
              rate.rateKey ||
              null,
            // GRN (apiId 20): the search session this room's rate key belongs
            // to, as the room list / recheck returned it. The booking goes
            // out on that session, not a newer search of the same hotel.
            // Null on other suppliers.
            supplierSessionId: rate.supplierSessionId || null,
            // Darina free-cancellation deadline shown to the customer at
            // rate-selection time (ISO yyyy-MM-dd). BE audits this in
            // DarinaHotelBookingService so we know exactly which cut-off
            // was in effect when the booking was confirmed. Null / ignored
            // by other suppliers.
            cancellationDeadline: rate.deadlineDate || null,
            // GRN (apiId 20): this room's rechecked cancellation policy,
            // exactly as displayed on this page — persisted per room so
            // Booking Details and the voucher show the accepted terms.
            // Bundled → identical on every room; non-bundled → per room.
            // Null on other suppliers.
            ...(Number(bookingData?.payload?.apiId) === 20
              ? {
                  refundCategory: rate.refundCategory || null,
                  refundStatus: rate.refundStatus || null,
                  cancelByDate: rate.cancelByDate || null,
                  freeCancellationUntil: rate.freeCancellationUntil || null,
                  noShowFeeText: rate.noShowFeeText || null,
                  policyTimezone: rate.policyTimezone || "IST",
                  policyText: rate.policyText || null,
                  cancellationPolicyLines: buildGrnPolicyLines([rate]),
                }
              : {}),
            guests: room.guests.map((guest) => ({
              salutation: guest.salutation,
              firstName: guest.firstName,
              middleName: guest.middleName || "",
              lastName: guest.lastName,
              gender: guest.gender,
              isChild: guest.isChild,
            })),
          };
        }),
        // Remarks + Tourism Dirhams UI hidden (matches Inhouse); send
        // safe defaults so the backend payload contract is unchanged.
        remarks: "",
        // Backend accepts either a String or an array (@JsonFormat
        // ACCEPT_SINGLE_VALUE_AS_ARRAY on HotelBookingRequest.specialRequests).
        specialRequests: specialRequests,
        tourismDirhams: 0,
        // Booking-Done-For + payment mode — match Inhouse payload keys.
        bookingDoneFor: bookingDoneFor.trim() || null,
        paymentMode,
        bookingConfirmation: bookingConfirmation || "Book & Voucher",
        // ── Last Minute marker (Phase 6) ─────────────────────────────────
        // Present only when the operator arrived from the Last Minute page's
        // API-hotel branch (LastMinuteBookingPage.handleViewRooms stamps
        // payload.lastMinuteBooking=true before navigating here). Every
        // pre-existing caller — /new-booking/hotel's supplier flow — leaves
        // this undefined, so nothing about their payload changes.
        //
        // The backend's BookingFlagStamper reads these two fields and, when
        // hbs.last-minute.api-hotels.enabled is on, tags the freshly
        // persisted hotel_booking row as LAST_MINUTE. With the property off
        // the booking still succeeds; it is simply persisted as an ordinary
        // hotel booking (see BookingFlagStamper's kill-switch handling).
        lastMinuteBooking:
          bookingData?.payload?.lastMinuteBooking === true ? true : undefined,
        // Same idea for the Long Stay page's supplier hotels: bookingType alone
        // tells BookingFlagStamper to tag the row LONG_STAY.
        bookingType:
          bookingData?.payload?.lastMinuteBooking === true
            ? "LAST_MINUTE"
            : bookingData?.payload?.longStayBooking === true
              ? "LONG_STAY"
              : bookingData?.payload?.dayStayBooking === true
                ? "DAY_STAY"
                : undefined,

        // Display-currency preference carried through from the search /
        // room-list flow. Persisted on HotelBooking.displayCurrencyCode
        // and HotelBooking.displayAmount so the Booking Detail page and
        // Invoice PDF can render the SAME converted value the operator
        // saw at booking time (matches Inhouse's behavior at
        // InhouseHotelBookingService.java:964-971). Null when the
        // operator kept the default AED display.
        displayCurrencyCode:
          displayCurrency?.code && displayCurrency.code !== "AED"
            ? displayCurrency.code
            : null,
        displayCurrencyRate:
          displayCurrency?.code && displayCurrency.code !== "AED"
            && Number(displayCurrency.factor) > 0
            ? Number(displayCurrency.factor)
            : null,

      };

      setPendingPayload(payload);
      setShowConfirmModal(true);
    } catch (err) {
      console.error("booking payload error", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmBooking = async () => {
    if (!pendingPayload) return;
    // Supplier logins stop here: the booking is never sent.
    if (blockSupplierBooking()) return;
    // Keep the summary modal open while /api/hotel-booking/create is in
    // flight — the Confirm button already renders a spinner + "Processing…"
    // label off `isSubmitting`, but the modal used to close synchronously
    // here so the operator never saw it. Modal is dismissed in `finally`
    // below once the outcome (success or failure) is known.
    setIsSubmitting(true);

    try {
      // Re-apply the modal's current Vouchered / Confirmed choice on
      // submit. handleSubmit snapshotted bookingConfirmation into
      // pendingPayload before the modal opened, so a mid-modal radio
      // change would otherwise be dropped. Rebuild only the two fields
      // the backend actually reads.
      const effectivePayload = {
        ...pendingPayload,
        isBookandVoucher: bookingConfirmation === "Book & Voucher",
        bookingConfirmation: bookingConfirmation || "Book & Voucher",
      };

      const agentId = effectivePayload.agentId;
      // GRN (apiId 20): rooms sharing a rateKey each carry the ONE bundle
      // price, so count it once — the same rule as `totalPrice` below, the
      // backend's applyBundleSplit and the CC Avenue amount. Other suppliers
      // sum every room as before.
      const seenGrnRateKeys = new Set();
      const requiredAmount = effectivePayload.rooms.reduce((sum, r, i) => {
        if (Number(effectivePayload.apiId) === 20) {
          const key = r.rateKey || `row-${i}`;
          if (seenGrnRateKeys.has(key)) return sum;
          seenGrnRateKeys.add(key);
        }
        return sum + (r.rate || 0);
      }, 0);

      // A hold takes no credit at create — ATHARVA holds the room at the
      // supplier and vouchers later; a hold-capable API books the room now
      // and settles the agent's credit on Reconfirm. Either way the
      // client-side credit gate must not block a valid hold. Keyed off the
      // explicit "Hold & Book Later" choice rather than isBookandVoucher,
      // which is also false whenever the picker was never shown.
      const isHoldMode =
        (effectivePayload.apiId === 3 || isHoldEligible(bookingData)) &&
        effectivePayload.bookingConfirmation === "Hold & Book Later";

      if (!isHoldMode) {
        const creditResponse = await axiosInstance.get(
          `/api/agent-credit-limit/check-sufficient-credit?agentId=${agentId}&requiredAmount=${requiredAmount}`,
        );

        if (creditResponse.data === false) {
          // ❌ Not enough credit — hand off to the online-payment chain
          // instead of a dead-end toast. Mirrors HotelBookingPage.jsx:
          //   • RateHawk (apiId=14) has a proper online-payment redirect
          //     flow wired to CC Avenue, so we always open a payment
          //     modal for it (never dead-end on a toast).
          //   • Card mode disabled for the agent → block with the
          //     "Booking Cannot Be Completed" modal.
          //   • Card mode enabled                → open "Online Payment
          //     Required" (Pay/Cancel); Pay opens the gateway picker,
          //     which redirects to CC Avenue.
          //   • Non-RateHawk suppliers with no card path fall back to the
          //     existing toast-and-abort behaviour.
          const isRatehawkFlow =
            Number(bookingData?.payload?.apiId) === 14;
          setInsufficientAmount(Number(requiredAmount) || 0);
          setShowConfirmModal(false);
          if (!agentCardPaymentEnabled) {
            if (isRatehawkFlow) {
              setShowNoPaymentPathModal(true);
              return;
            }
            toast.error(
              "Insufficient credit. Please proceed with online payment.",
            );
            return;
          }
          setShowInsufficientModal(true);
          return; // handled by the payment popup
        }
      }

      // Every supplier booking makes one or more supplier calls, each allowed
      // 180 s (RateHawk adds up to 300 s of status checks). The shared
      // AxiosInstance's 30 s default would show "timeout of 30000ms exceeded"
      // while the booking is still going through on the backend, so the page
      // waits as long as a booking can take (config/apiTimeouts). The limit
      // only matters when no answer comes; a quick booking returns at once.
      const response = await axiosInstance.post(
        "/api/hotel-booking/create",
        effectivePayload,
        { timeout: SUPPLIER_BOOKING_TIMEOUT_MS },
      );
      const bookingResponse = response.data;

      // Backend returns "CONFIRMED" for Inhouse and "Reconfirmed" for API
      // suppliers (IWTX/X3/etc. — see HotelBookingResponse.success
      // factories). Both mean the booking was created; failures come back
      // as "FAILED" or "NOT_IMPLEMENTED". Match case-insensitively so a
      // successful IWTX/X3 booking doesn't fall through to the error toast.
      const statusUpper = String(bookingResponse?.status || "").toUpperCase();
      const isSuccess =
        (statusUpper === "CONFIRMED" || statusUpper === "RECONFIRMED") &&
        bookingResponse?.bookingId != 0;

      if (bookingResponse && isSuccess) {
        toast.success(hideSupplierName(bookingResponse.message));
        // Clear the cached booking payload so a browser-back or stale tab
        // can't resubmit the already-consumed Atharva tokenId / hKey /
        // per-room rateKey — those are single-use at the supplier and
        // sending them a second time re-fires HPreBooking + HCreateBooking
        // against stale search results (Atharva certification bug #3,
        // "for a new booking attempt, please perform a fresh search
        // first"). Also clear the room-list payload so any further
        // booking is forced to originate from a fresh HotelSearch →
        // RoomList flow with newly-issued keys.
        try {
          sessionStorage.removeItem("bookingData");
          sessionStorage.removeItem("roomListPayload");
        } catch (_) {
          /* sessionStorage may be blocked; navigation still proceeds. */
        }
        // All suppliers land on the booking list after a successful confirm
        // (matches IWTX / X3 / ATHARVA / DARINA / JUMEIRAH / JUNIPER). GRN
        // used to route straight to its detail page instead but the client
        // asked for uniform post-confirm UX — the detail page is still one
        // click away from the list row. Last Minute bookings land on the
        // Last Minute list instead (sessionStorage was cleared above, so the
        // flag comes from state).
        navigate(
          postBookingListPath(
            bookingData?.payload?.lastMinuteBooking === true,
            bookingData?.payload?.longStayBooking === true,
            bookingData?.payload?.dayStayBooking === true,
          ),
        );
      } else if (statusUpper === "DUPLICATE") {
        // GRN error code 6000 — the exact booking already exists at the
        // supplier. Show a dedicated modal (not a toast) so the operator
        // has to acknowledge before continuing, and doesn't retry blindly.
        setDuplicateMessage(
          hideSupplierName(bookingResponse?.message) ||
            "Duplicate booking detected. This exact booking was already made. Please check your recent bookings before retrying.",
        );
        setShowDuplicateModal(true);
      } else {
        // Surface backend / IWTX validation message when present (e.g.
        // "invalid_passengers[0].gender") instead of the generic
        // "please try again" that hides the real cause.
        const detail =
          bookingResponse?.message ||
          bookingResponse?.error ||
          "Booking submission failed. Please try again.";
        toast.error(hideSupplierName(detail));
      }
    } catch (err) {
      console.error("Error in booking confirmation:", err);
      const detail =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        "Booking submission failed. Please try again.";
      toast.error(hideSupplierName(detail));
    } finally {
      setIsSubmitting(false);
      setShowConfirmModal(false);
    }
  };

  // Honor the operator's display-currency preference carried through from
  // the search/room-list flow via bookingData.displayCurrency ({ code,
  // factor }). Rates in bookingData.selectedRate[i].rate are AED-native
  // (per the FE contract — see the comment on formatPrice in
  // ExternalApiRoomList.jsx); we multiply by the display factor and label
  // with the display code so the "Selling Price / Total / Payable" values
  // here match what the Room Details modal showed. Falls back to raw AED
  // when no displayCurrency was passed (older sessionStorage payloads).
  const displayCurrency = bookingData?.displayCurrency || { code: "AED", factor: 1 };
  const formatPrice = (price) => {
    const factor = Number(displayCurrency.factor) > 0
      ? Number(displayCurrency.factor)
      : 1;
    const code = displayCurrency.code || "AED";
    const converted = (Number(price) || 0) * factor;
    return `${code} ${converted.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  // Derived pricing — computed BEFORE the early return so the useMemo /
  // useEffect calls below stay in the same call order every render
  // (rules-of-hooks). Safe access resolves a null bookingData to 0.
  const selectedRate = bookingData?.selectedRate || [];
  // GRN (apiId 20) bundled multi-room: ONE rate key covers every room and
  // every room row carries the FULL bundle price (the backend splits it per
  // room on persist — see applyBundleSplit). Summing per room doubled the
  // checkout total and the client-side credit prediction for a 2-room
  // bundle, so count each rate key once. Non-bundled rooms have distinct
  // keys and still add up. Other suppliers are untouched.
  const totalPrice = (() => {
    if (Number(bookingData?.payload?.apiId) === 20) {
      const seen = new Set();
      return selectedRate.reduce((sum, room, i) => {
        const key = room?.atharvaRateKey || room?.rateKey || `row-${i}`;
        if (seen.has(key)) return sum;
        seen.add(key);
        return sum + parseFloat(room?.rate || 0);
      }, 0);
    }
    return selectedRate.reduce(
      (sum, room) => sum + parseFloat(room.rate || 0),
      0,
    );
  })();

  // ── GRN "Payable at Hotel" summary ──────────────────────────────
  // Aggregate the guest-paid property charges across the picked rates
  // (payableAtHotel* set from GRN's price_details.hotel_charges[]
  // rows with included:false). Bundled bookings pass one rate;
  // non-bundled multi-room bookings pass N rates whose charges sum.
  // Returns null when no rate carries a charge — every non-GRN
  // supplier ends up here, so their booking page stays unchanged.
  //
  // Currency handling: sums cleanly when every rate quoted its
  // charge in the SAME currency (the common case); a mix leaves
  // `amount` null with `description` still carrying the breakdown,
  // so the panel shows a warning even when the amount can't be
  // totalled into one number. Never combined into totalPrice: the
  // hotel bills it directly, we don't.
  const payableAtHotel = (() => {
    const allRows = selectedRate.filter(
      (r) => r?.payableAtHotelAmount != null || r?.payableAtHotelDescription,
    );
    if (!allRows.length) return null;
    // Count each GRN RATE once, not each room. A bundled rate covers every
    // room with ONE hotel_charges[] figure, and every room row carries that
    // same bundle-level value — summing per room doubled it for a 2-room
    // booking (GRN said 20, the page showed 40). Non-bundled rooms carry
    // distinct rate keys, so their charges still add up — the same rule
    // the backend applies (one charge per picked rate).
    const seenKeys = new Set();
    const rows = allRows.filter((r, i) => {
      // RateHawk rows have no rateKey: their book_hash (roomTypeCode) names
      // the rate, so a rate's taxes are counted once, like GRN's charges.
      const key = r?.atharvaRateKey || r?.rateKey || r?.roomTypeCode || `row-${i}`;
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    });
    const currencies = new Set();
    let sum = 0;
    let summable = true;
    const labels = new Set();
    for (const r of rows) {
      if (r.payableAtHotelDescription) labels.add(r.payableAtHotelDescription);
      if (r.payableAtHotelAmount == null) {
        summable = false;
        continue;
      }
      const c = (r.payableAtHotelCurrency || "AED").toUpperCase();
      currencies.add(c);
      sum += Number(r.payableAtHotelAmount) || 0;
    }
    const oneCurrency = currencies.size <= 1;
    return {
      amount: summable && oneCurrency ? sum : null,
      currency: oneCurrency ? [...currencies][0] || "AED" : null,
      description: [...labels].join(", ") || null,
    };
  })();

  const isAdmin = activeUserRole === "ADMIN";

  // ── Payment Mode availability (mirrors Inhouse's 3-scenario logic) ──
  // Client-side prediction only. The server /api/hotel-booking/create
  // enforces the definitive credit check on submit (via
  // /api/agent-credit-limit/check-sufficient-credit inside
  // confirmBooking), so a wrong client guess here just adjusts UX —
  // never lets a booking through it shouldn't.
  const hasSufficientCredit = useMemo(() => {
    if (agentAvailableBalance == null) return null;
    return Number(agentAvailableBalance) >= totalPrice;
  }, [agentAvailableBalance, totalPrice]);

  const noPaymentPathAvailable =
    hasSufficientCredit === false && !agentCardPaymentEnabled;

  const paymentModeOptions = useMemo(() => {
    if (hasSufficientCredit === true) {
      return [{ value: "CREDITLIMIT", label: "Credit Limit" }];
    }
    if (hasSufficientCredit === false && agentCardPaymentEnabled) {
      return [{ value: "CARD", label: "Card" }];
    }
    if (hasSufficientCredit === false && !agentCardPaymentEnabled) {
      return [];
    }
    // hasSufficientCredit still null → default to Credit Limit so
    // nothing flashes empty during first render.
    return [{ value: "CREDITLIMIT", label: "Credit Limit" }];
  }, [hasSufficientCredit, agentCardPaymentEnabled]);

  useEffect(() => {
    if (paymentModeOptions.length === 0) return;
    if (!paymentModeOptions.some((o) => o.value === paymentMode)) {
      setPaymentMode(paymentModeOptions[0].value);
    }
  }, [paymentModeOptions, paymentMode]);

  if (!bookingData) return <div>Loading booking data...</div>;

  const { hotelStaticData, payload } = bookingData;
  // Tourism Dirhams input removed on this page; treat as 0 so the
  // sidebar row auto-hides and New Total equals Selling Price.
  const tourismDirhamsAmount = 0;
  const newTotal = totalPrice;

  // Cancellation / refundability signals for the confirm modal — mirror
  // the Inhouse derivations in HotelBookingPage.jsx so this modal renders
  // the same non-refundable warning / deadline pill / payment-mode badge
  // combination. Reads `nonRefundable` and `deadlineDate` from
  // bookingData.selectedRate (both populated by the prebook pass).
  const isNonRefundableRate = selectedRate.some(
    (r) =>
      r?.nonRefundable === true ||
      r?.nonRefundable === "true" ||
      r?.nonRefundable === "Y",
  );
  // Display + gate deadline for the confirm modal. Routed through the SAME
  // deriveDeadlineDate helper that isHoldEligible and the persisted deadline
  // use, so every screen and the saved booking agree — the previous inline
  // "r?.deadlineDate only" read fired only for Atharva / Darina / GoGlobal and
  // silently returned null for IWTX / X3 / RateHawk / Jumeirah / GRN, leaving
  // the "Passed" badge invisible for a rate whose window HAD already closed.
  const cancellationDeadline = deriveDeadlineDate(selectedRate);
  const isOutsideDeadline = (() => {
    if (!cancellationDeadline) return false;
    // RateHawk: past from its exact UAE minute; others: from the next UAE day.
    return isResolvedDeadlinePassed(cancellationDeadline);
  })();

  // ── Quotation PDF ─────────────────────────────────────────────────────
  // Quotes what this page shows: hotel, stay, guests and meal plans from the
  // Booking Summary and the Selling Price / New Total from Price Details, in
  // the display currency exactly like formatPrice. Cancellation text and the
  // deadline use the same helpers the create payload persists. Serves the
  // Hotel flow for supplier APIs and Last Minute bookings of API hotels.
  const buildApiHotelQuotationPayload = () => {
    if (!selectedRate.length || !hotelStaticData || !payload) return null;
    const factor =
      Number(displayCurrency.factor) > 0 ? Number(displayCurrency.factor) : 1;
    const toDisplay = (aed) =>
      Math.round((Number(aed) || 0) * factor * 100) / 100;
    const apiId = Number(payload.apiId);
    const checkInAt = new Date(toLocalDateTime(payload.checkInDate));
    const checkOutAt = new Date(toLocalDateTime(payload.checkOutDate));
    const nights =
      isNaN(checkInAt.getTime()) || isNaN(checkOutAt.getTime())
        ? null
        : Math.max(
            1,
            Math.round((checkOutAt - checkInAt) / (1000 * 60 * 60 * 24)),
          );
    const nightsText = nights ? `${nights} Night${nights === 1 ? "" : "s"}` : "";
    const searchRooms = Array.isArray(payload.rooms) ? payload.rooms : [];
    const describeGuests = (room) => {
      if (!room) return "";
      const adults = Number(room.adults) || 0;
      const children = Number(room.children) || 0;
      return `${adults} Adult${adults === 1 ? "" : "s"}${
        children ? `, ${children} Child${children === 1 ? "" : "ren"}` : ""
      }`;
    };
    const isRoomNonRefundable = (room) =>
      room?.nonRefundable === true ||
      room?.nonRefundable === "true" ||
      room?.nonRefundable === "Y";

    const leadRoom = rooms[leadIndex.roomIdx] || rooms[0];
    const leadGuest =
      leadRoom?.guests?.[leadIndex.guestIdx] ||
      leadRoom?.guests?.[0] ||
      rooms[0]?.guests?.[0] ||
      {};
    const leadNames = [leadGuest.firstName, leadGuest.middleName, leadGuest.lastName]
      .map((p) => (p ? String(p).trim() : ""))
      .filter(Boolean);
    const leadName = leadNames.length
      ? [leadGuest.salutation ? String(leadGuest.salutation).trim() : "", ...leadNames]
          .filter(Boolean)
          .join(" ")
      : "";

    // One line per room at its rate. GRN (apiId 20) bundled rooms share one
    // rate key and each carries the full bundle price, so they collapse into
    // one line — the same rule totalPrice applies.
    const groups = [];
    const groupByKey = new Map();
    selectedRate.forEach((room, i) => {
      const key =
        apiId === 20
          ? room?.atharvaRateKey || room?.rateKey || `row-${i}`
          : `row-${i}`;
      if (groupByKey.has(key)) {
        groupByKey.get(key).roomIdxs.push(i);
        return;
      }
      const group = { room, roomIdxs: [i] };
      groupByKey.set(key, group);
      groups.push(group);
    });
    const priceItems = groups.map(({ room, roomIdxs }) => ({
      description: `${roomIdxs.length > 1 ? "Rooms" : "Room"} ${roomIdxs
        .map((i) => i + 1)
        .join(" & ")} - ${room?.roomCategory || "Room"}`,
      details: [
        room?.mealPlan,
        roomIdxs
          .map((i) => describeGuests(searchRooms[i]))
          .filter(Boolean)
          .join(" / "),
        nightsText,
      ]
        .filter(Boolean)
        .join(", "),
      amount: toDisplay(room?.rate),
    }));

    const cancellationPolicy = [];
    if (apiId === 20) {
      cancellationPolicy.push(...buildGrnPolicyLines(selectedRate));
    } else {
      const deadline = deriveDeadlineDate(selectedRate);
      if (deadline) {
        cancellationPolicy.push(
          `Cancellation deadline: ${deadline.toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })}.`,
        );
      }
      selectedRate.forEach((room, i) => {
        const label = selectedRate.length > 1 ? `Room ${i + 1}: ` : "";
        if (isRoomNonRefundable(room)) {
          cancellationPolicy.push(`${label}Non-refundable rate.`);
          return;
        }
        (Array.isArray(room?.cancellationPolicy) ? room.cancellationPolicy : [])
          .map((p) => stripPolicyHtml(p?.policyText))
          .filter(Boolean)
          .forEach((text) => cancellationPolicy.push(`${label}${text}`));
      });
    }

    const notes = [];
    if (payableAtHotel) {
      notes.push(
        `Payable at hotel${
          payableAtHotel.description ? ` (${payableAtHotel.description})` : ""
        }${
          payableAtHotel.amount != null
            ? `: ${payableAtHotel.currency || "AED"} ${Number(
                payableAtHotel.amount,
              ).toFixed(2)}`
            : ""
        } - not included in the total; collected by the hotel at check-in.`,
      );
    }

    return {
      bookingType: payload.lastMinuteBooking === true ? "LAST_MINUTE" : "HOTEL",
      agentId: Number(payload.agentId) || null,
      currency: displayCurrency.code || "AED",
      serviceName:
        hotelStaticData.hotelName || selectedRate[0]?.hotelName || "",
      serviceSubtitle: hotelStaticData.address || "",
      customerName: leadName || null,
      details: [
        { label: "Check-in", value: formatDateTime(payload.checkInDate) },
        { label: "Check-out", value: formatDateTime(payload.checkOutDate) },
        { label: "Nights", value: nights ? String(nights) : "" },
        { label: "Rooms", value: String(selectedRate.length) },
        {
          label: "Guests",
          value: searchRooms
            .map((room, i) => `Room ${i + 1}: ${describeGuests(room)}`)
            .join("\n"),
        },
        {
          label: "Meal Plan",
          value: selectedRate
            .map((room, i) => `Room ${i + 1}: ${room?.mealPlan || "-"}`)
            .join("\n"),
        },
        {
          label: "Star Rating",
          value:
            hotelStaticData.starRating != null
              ? `${hotelStaticData.starRating} Star`
              : "",
        },
        {
          label: "Refund Status",
          value:
            apiId === 20
              ? ""
              : selectedRate
                  .map(
                    (room, i) =>
                      `Room ${i + 1}: ${
                        isRoomNonRefundable(room) ? "Non-Refundable" : "Flexible"
                      }`,
                  )
                  .join("\n"),
        },
      ],
      priceItems,
      totalAmount: toDisplay(newTotal),
      cancellationPolicy: [...new Set(cancellationPolicy)],
      notes,
    };
  };

  return (
    <div className="min-vh-100 bg-light d-flex flex-column hotel-booking-container">
      <TopBar />
      <div className="main-content">
        <Sidebar />
        <main className="content-wrapper py-4">
          <Container fluid="xl">
            {/* Results-page heading — same "Accommodation" tag Inhouse uses.
                Right-side agent balance is shown in red per the operator's
                request; only rendered when the credit-limit endpoint has
                returned a number for the current agent. */}
            <div
              className="hs-page-heading d-flex justify-content-between align-items-center flex-wrap gap-2"
            >
              <h3 className="hs-page-heading-title mb-0">Accommodation</h3>
              {agentAvailableBalance != null && (
                <div
                  className="fw-bold"
                  style={{ color: "#dc2626" }}
                  title="Available agent balance"
                >
                  Available Balance: {formatPrice(agentAvailableBalance)}
                </div>
              )}
            </div>

            {isOutsideDeadline && !isNonRefundableRate && (
              <Alert variant="danger" className="mb-3 py-2">
                <strong>Free-cancellation window has passed</strong>
                {cancellationDeadline
                  ? ` (${cancellationDeadline.toLocaleDateString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })})`
                  : ""}
                {" "}— the free-cancellation cut-off is now in the past.
                Cancellation charges will apply if the booking is cancelled after
                confirmation.
              </Alert>
            )}
            <Form onSubmit={openPolicyConsent}>
              <Row className="g-3">
                {/* ────────────── Left column ────────────── */}
                <Col lg={8} className="hbp-left-col">
                  {/* Guest Details */}
                  <Card className="mb-2 shadow-sm border-0">
                    <Card.Header className="bg-light py-2">
                      <div className="d-flex align-items-center">
                        <Button
                          variant="outline-secondary"
                          size="sm"
                          onClick={() => navigate("/api-room-list")}
                          className="me-3"
                        >
                          ← Back
                        </Button>
                        <h6 className="mb-0 fw-bold text-dark">
                          Guest Details
                        </h6>
                      </div>
                    </Card.Header>
                    <Card.Body className="p-0">
                      <Accordion
                        alwaysOpen
                        defaultActiveKey={rooms.map((_, i) => i.toString())}
                        className="guest-details-accordion"
                      >
                        {rooms.map((room, roomIndex) => {
                          const slot = selectedRate[roomIndex] || {};
                          return (
                            <Accordion.Item
                              key={roomIndex}
                              eventKey={roomIndex.toString()}
                              className="mb-3 guest-room-item"
                            >
                              <Accordion.Header className="bg-primary text-white">
                                <h6 className="mb-0 fw-bold w-100 d-flex flex-wrap align-items-center gap-2">
                                  <span>
                                    Room {roomIndex + 1}
                                    {slot.roomCategory
                                      ? ` - ${slot.roomCategory}`
                                      : ""}
                                  </span>
                                  {slot.mealPlan && (
                                    <Badge
                                      bg="light"
                                      text="dark"
                                      className="ms-2"
                                    >
                                      <FaUtensils className="me-1" />
                                      {slot.mealPlan}
                                    </Badge>
                                  )}
                                  {/* Free-cancellation cut-off. Rendered by the
                                      SAME resolver the room list uses, over the
                                      same rate fields, so /api-room-list and this
                                      page cannot print different dates. Replaces
                                      three per-supplier blocks that each parsed a
                                      different field their own way — Atharva even
                                      showed a deadline with 2 days subtracted.
                                      GRN keeps its own IST pill just below. */}
                                  {Number(bookingData?.payload?.apiId) !== 20 && (
                                    <span
                                      className="ms-2 small fw-normal"
                                      style={{ opacity: 0.95 }}
                                    >
                                      | <RateDeadlinePill rate={slot} />
                                    </span>
                                  )}

                                  {/* GRN (apiId 20): "Free cancellation until
                                      dd MMM yyyy, hh:mm AM/PM IST" straight from
                                      GRN's rechecked cancel_by_date (its policy
                                      timestamps are Indian Standard Time), or the
                                      Partially / Non-refundable summary. Per slot,
                                      because non-bundled rooms differ. */}
                                  {Number(bookingData?.payload?.apiId) === 20 && (
                                    <span
                                      className="ms-2 small fw-normal"
                                      style={{ opacity: 0.95 }}
                                    >
                                      | <GrnDeadlinePill rate={slot} />
                                    </span>
                                  )}
                                  {/* {slot.rate != null && (
                                    <span
                                      className="ms-auto small fw-normal"
                                      style={{ opacity: 0.9 }}
                                    >
                                      {formatPrice(slot.rate)}
                                    </span>
                                  )} */}
                                </h6>
                              </Accordion.Header>
                              <Accordion.Body className="p-3">
                                {/* Column headers — matches Inhouse's
                                    Guest Details grid layout with an
                                    added Gender column (IWTX-mandatory
                                    per docs.iol-x.com) and a Lead radio
                                    column that replaces the separate
                                    Primary Guest Details card. */}
                                <Row className="fw-semibold small text-muted px-2 mb-1 d-none d-md-flex">
                                  <Col md={2}>Passenger</Col>
                                  <Col md={2}>Title *</Col>
                                  <Col md={2}>First Name *</Col>
                                  <Col md={2}>Last Name *</Col>
                                  <Col md={2}>Gender *</Col>
                                  <Col md={2} className="text-center">
                                    Lead
                                  </Col>
                                </Row>
                                {room.guests.map((guest, guestIndex) => (
                                  <div
                                    key={guestIndex}
                                    className="guest-row mb-2"
                                  >
                                    <Row className="align-items-center g-2">
                                      <Col md={2}>
                                        <span className="fw-semibold text-muted">
                                          {guest.isChild
                                            ? `Child ${
                                                guestIndex - room.adults + 1
                                              } (Age: ${
                                                room.childAges[
                                                  guestIndex - room.adults
                                                ]
                                              })`
                                            : `Adult ${guestIndex + 1}`}{" "}
                                          *
                                        </span>
                                      </Col>
                                      <Col md={2}>
                                        <Form.Select
                                          value={guest.salutation}
                                          onChange={(e) =>
                                            handleGuestChange(
                                              roomIndex,
                                              guestIndex,
                                              "salutation",
                                              e.target.value,
                                            )
                                          }
                                          className="form-control-sm"
                                          isInvalid={
                                            !!validationErrors[
                                              `room_${roomIndex}_guest_${guestIndex}_salutation`
                                            ]
                                          }
                                        >
                                          <option value="">SELECT</option>
                                          <option value="Mr">Mr</option>
                                          <option value="Mrs">Mrs</option>
                                          <option value="Ms">Ms</option>
                                          <option value="Dr">Master</option>
                                        </Form.Select>
                                        {validationErrors[
                                          `room_${roomIndex}_guest_${guestIndex}_salutation`
                                        ] && (
                                          <Form.Control.Feedback type="invalid">
                                            {
                                              validationErrors[
                                                `room_${roomIndex}_guest_${guestIndex}_salutation`
                                              ]
                                            }
                                          </Form.Control.Feedback>
                                        )}
                                      </Col>
                                      <Col md={2}>
                                        <Form.Control
                                          type="text"
                                          placeholder="First Name *"
                                          value={guest.firstName}
                                          onChange={(e) =>
                                            handleGuestChange(
                                              roomIndex,
                                              guestIndex,
                                              "firstName",
                                              e.target.value,
                                            )
                                          }
                                          className="form-control-sm"
                                          isInvalid={
                                            !!validationErrors[
                                              `room_${roomIndex}_guest_${guestIndex}_firstName`
                                            ]
                                          }
                                        />
                                        {validationErrors[
                                          `room_${roomIndex}_guest_${guestIndex}_firstName`
                                        ] && (
                                          <Form.Control.Feedback type="invalid">
                                            {
                                              validationErrors[
                                                `room_${roomIndex}_guest_${guestIndex}_firstName`
                                              ]
                                            }
                                          </Form.Control.Feedback>
                                        )}
                                      </Col>
                                      <Col md={2}>
                                        <Form.Control
                                          type="text"
                                          placeholder="Last Name *"
                                          value={guest.lastName}
                                          onChange={(e) =>
                                            handleGuestChange(
                                              roomIndex,
                                              guestIndex,
                                              "lastName",
                                              e.target.value,
                                            )
                                          }
                                          className="form-control-sm"
                                          isInvalid={
                                            !!validationErrors[
                                              `room_${roomIndex}_guest_${guestIndex}_lastName`
                                            ]
                                          }
                                        />
                                        {validationErrors[
                                          `room_${roomIndex}_guest_${guestIndex}_lastName`
                                        ] && (
                                          <Form.Control.Feedback type="invalid">
                                            {
                                              validationErrors[
                                                `room_${roomIndex}_guest_${guestIndex}_lastName`
                                              ]
                                            }
                                          </Form.Control.Feedback>
                                        )}
                                      </Col>
                                      <Col md={2}>
                                        <Form.Select
                                          value={guest.gender}
                                          onChange={(e) =>
                                            handleGuestChange(
                                              roomIndex,
                                              guestIndex,
                                              "gender",
                                              e.target.value,
                                            )
                                          }
                                          className="form-control-sm"
                                          isInvalid={
                                            !!validationErrors[
                                              `room_${roomIndex}_guest_${guestIndex}_gender`
                                            ]
                                          }
                                        >
                                          <option value="">Gender</option>
                                          <option value="Male">Male</option>
                                          <option value="Female">Female</option>
                                          <option value="Other">Other</option>
                                        </Form.Select>
                                        {validationErrors[
                                          `room_${roomIndex}_guest_${guestIndex}_gender`
                                        ] && (
                                          <Form.Control.Feedback type="invalid">
                                            {
                                              validationErrors[
                                                `room_${roomIndex}_guest_${guestIndex}_gender`
                                              ]
                                            }
                                          </Form.Control.Feedback>
                                        )}
                                      </Col>
                                      {/* Lead radio — picks the primary
                                          guest at submit time. Same
                                          pattern Inhouse HotelBookingPage
                                          uses; replaces the redundant
                                          Primary Guest Details card. */}
                                      <Col md={2} className="text-center">
                                        <Form.Check
                                          type="radio"
                                          name="leadGuest"
                                          id={`lead_${roomIndex}_${guestIndex}`}
                                          checked={
                                            leadIndex.roomIdx === roomIndex &&
                                            leadIndex.guestIdx === guestIndex
                                          }
                                          onChange={() =>
                                            setLeadIndex({
                                              roomIdx: roomIndex,
                                              guestIdx: guestIndex,
                                            })
                                          }
                                          disabled={guest.isChild}
                                          title={
                                            guest.isChild
                                              ? "Children cannot be the lead passenger"
                                              : "Set as lead passenger"
                                          }
                                        />
                                      </Col>
                                    </Row>
                                    {guestIndex < room.guests.length - 1 && (
                                      <hr className="my-3" />
                                    )}
                                  </div>
                                ))}
                              </Accordion.Body>
                            </Accordion.Item>
                          );
                        })}
                      </Accordion>
                    </Card.Body>
                  </Card>

                  {/* PAN Card capture — rendered when EITHER supplier
                      requires PAN on the primary guest:
                        • Atharva (apiId=3) + Indian primary guest —
                          §6.1 mandates PAN or HCreateBooking rejects with
                          error 3006 ("Invalid PAN details").
                        • GRN (apiId=20) + rate.pan_required=true — GRN
                          returns an error envelope when holder.pan_number
                          is missing on a pan_required rate.
                      The card is fully hidden when neither applies, so
                      every other supplier / non-PAN rate keeps its
                      existing 4-card layout unchanged. The PAN Card Type
                      dropdown is Atharva-only; the PAN Company Name
                      input is GRN-only (optional, for corporate PANs). */}
                  {requiresPan() && (
                    <Card className="p-4 mb-2 shadow-sm border-0">
                      <h5 className="mb-1 fw-bold">
                        Primary Guest PAN Details
                      </h5>
                      <div className="text-muted small mb-3">
                        {requiresAtharvaPan()
                          ? supplierText(
                              "PAN is required for Indian nationals booking with Atharva. Enter the primary guest's PAN card details.",
                              "PAN is required for Indian nationals on this booking. Enter the primary guest's PAN card details.",
                            )
                          : supplierText(
                              "This GRN rate mandates PAN on the holder. Enter the primary guest's PAN details.",
                              "This rate mandates PAN on the holder. Enter the primary guest's PAN details.",
                            )}
                      </div>
                      <Row className="g-3">
                        <Col md={6}>
                          <Form.Group>
                            <Form.Label className="fw-semibold">
                              PAN Card No <span className="text-danger">*</span>
                            </Form.Label>
                            <Form.Control
                              type="text"
                              value={panCardNo}
                              maxLength={10}
                              placeholder="Enter 10-character PAN"
                              isInvalid={!!validationErrors.panCardNo}
                              onChange={(e) => {
                                // Uppercase-only on typing so the pattern
                                // match in validateForm is stable regardless
                                // of caps lock state.
                                setPanCardNo(e.target.value.toUpperCase());
                                if (validationErrors.panCardNo) {
                                  setValidationErrors((prev) => {
                                    const next = { ...prev };
                                    delete next.panCardNo;
                                    return next;
                                  });
                                }
                              }}
                            />
                            {validationErrors.panCardNo && (
                              <Form.Control.Feedback type="invalid">
                                {validationErrors.panCardNo}
                              </Form.Control.Feedback>
                            )}
                          </Form.Group>
                        </Col>
                        {requiresAtharvaPan() && (
                          <Col md={6}>
                            <Form.Group>
                              <Form.Label className="fw-semibold">
                                PAN Card Type{" "}
                                <span className="text-danger">*</span>
                              </Form.Label>
                              <Form.Select
                                value={panCardType}
                                isInvalid={!!validationErrors.panCardType}
                                onChange={(e) => {
                                  setPanCardType(e.target.value);
                                  if (validationErrors.panCardType) {
                                    setValidationErrors((prev) => {
                                      const next = { ...prev };
                                      delete next.panCardType;
                                      return next;
                                    });
                                  }
                                }}
                              >
                                {/* Values are the Atharva PANCardType enum
                                    per §6.1 — sent verbatim on the wire. */}
                                <option value="2">Personal</option>
                                <option value="1">Corporate</option>
                                <option value="3">Government</option>
                                <option value="4">Proprietor</option>
                                <option value="5">Firm</option>
                                <option value="6">HUF</option>
                                <option value="7">Trust</option>
                                <option value="8">Education Society</option>
                              </Form.Select>
                              {validationErrors.panCardType && (
                                <Form.Control.Feedback type="invalid">
                                  {validationErrors.panCardType}
                                </Form.Control.Feedback>
                              )}
                            </Form.Group>
                          </Col>
                        )}
                        {requiresGrnPan() && (
                          <Col md={6}>
                            <Form.Group>
                              <Form.Label className="fw-semibold">
                                PAN Company Name{" "}
                                <span className="text-muted small">
                                  (optional)
                                </span>
                              </Form.Label>
                              <Form.Control
                                type="text"
                                value={panCompanyName}
                                placeholder="Only for corporate PANs"
                                onChange={(e) =>
                                  setPanCompanyName(e.target.value)
                                }
                              />
                            </Form.Group>
                          </Col>
                        )}
                      </Row>
                    </Card>
                  )}

                  {/* RATEHAWK (apiId=14): primary-guest email + phone are
                      auto-sourced from the chosen agent's registration
                      record (see the /api/agent/{id} fetch effect above),
                      so there's no input card here anymore. The payload
                      still emits these fields on RateHawk bookings via
                      requiresRatehawkContact() (see line 1010/1011). */}

                  {/* Special Requests card — matches Inhouse
                      HotelBookingPage: optional Booking Done For text
                      (admin only) at the top, then the 11-chip preset
                      grid inside .special-request-grid. */}
                  <Card className="p-4 mb-2 shadow-sm border-0">
                    <h5 className="mb-3 fw-bold">Special Requests</h5>
                    <Row className="g-3">
                      {isAdmin && (
                        <Col md={12}>
                          <Form.Group className="mb-2">
                            <Form.Label className="fw-semibold">
                              Booking Done For{" "}
                              <span className="text-muted small">
                                (optional)
                              </span>
                            </Form.Label>
                            <Form.Control
                              type="text"
                              value={bookingDoneFor}
                              onChange={(e) =>
                                setBookingDoneFor(e.target.value)
                              }
                              placeholder="Name of the person this booking is done for"
                            />
                          </Form.Group>
                        </Col>
                      )}
                      <Col md={12}>
                        <Form.Group className="mb-0">
                          <div className="special-request-grid">
                            {SPECIAL_REQUEST_OPTIONS.map((request) => (
                              <Form.Check
                                key={request}
                                type="checkbox"
                                id={`special-request-${request.replace(/[^a-zA-Z0-9]/g, "-")}`}
                                label={request}
                                checked={specialRequests.includes(request)}
                                onChange={() =>
                                  handleSpecialRequestToggle(request)
                                }
                                className="mb-2 special-request-check"
                              />
                            ))}
                          </div>
                        </Form.Group>
                      </Col>
                    </Row>
                  </Card>

                  {/* Payment Mode card — same 3-scenario logic Inhouse
                      HotelBookingPage uses:
                        1. Sufficient credit           → Credit Limit only
                        2. Insufficient + Card enabled → Card only + note
                        3. Insufficient + Card blocked → hard-block banner */}
                  <Card className="p-4 mb-2 shadow-sm border-0">
                    <h5 className="mb-3 fw-bold">Payment Mode</h5>
                    {paymentModeOptions.length > 0 ? (
                      <>
                        <Row className="g-3">
                          <Col md={6}>
                            <Form.Group>
                              <Form.Label className="fw-semibold mb-1">
                                Mode
                              </Form.Label>
                              <Form.Select
                                value={paymentMode}
                                onChange={(e) =>
                                  setPaymentMode(e.target.value)
                                }
                              >
                                {paymentModeOptions.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </Form.Select>
                            </Form.Group>
                          </Col>
                        </Row>
                        {hasSufficientCredit === false &&
                          agentCardPaymentEnabled && (
                            <div className="text-danger small mt-2 fw-semibold">
                              Insufficient credit. Pay with credit card
                              before time limit and reconfirm.
                            </div>
                          )}
                      </>
                    ) : (
                      <Alert variant="danger" className="mb-0">
                        You do not have sufficient credit limit, and online
                        card payment is not enabled for your account.
                        Therefore, this booking cannot be completed. Please
                        contact your account manager or administrator to
                        enable a payment method.
                      </Alert>
                    )}
                  </Card>
                </Col>

                {/* ────────────── Right sticky column ────────────── */}
                <Col lg={4} className="hbp-right-col">
                  <div className="hbp-sticky-summary">
                    {/* Booking Summary sidebar — same class + row pattern
                        as Inhouse (hbp-summary-*). */}
                    <Card className="shadow-sm rounded-3 mb-3 booking-summary-card border-0 overflow-hidden">
                      <Card.Header className="bg-primary text-white py-2 rounded-top">
                        <h6 className="mb-0 d-flex align-items-center">
                          <FaHotel className="me-2" /> Booking Summary
                        </h6>
                      </Card.Header>
                      <Card.Body className="p-3">
                        <div className="mb-3">
                          <div className="fw-bold text-primary mb-1">
                            {displayHotelName(hotelStaticData.hotelName)}
                          </div>
                          <div className="text-muted small mb-2">
                            {hotelStaticData.address}
                          </div>
                          <div className="d-flex flex-wrap align-items-center gap-2">
                            {hotelStaticData.starRating != null && (
                              <span className="badge bg-warning text-dark">
                                ⭐ {hotelStaticData.starRating} Star
                              </span>
                            )}
                          </div>
                          {/* Per-room refund badges — keeps API's multi-
                              rate display without cluttering the header. */}
                          {selectedRate.length > 0 && (
                            <div className="mt-2 d-flex flex-column gap-1">
                              {selectedRate.map((room, i) => (
                                <div
                                  key={i}
                                  className="d-flex align-items-center gap-2 small"
                                >
                                  <span className="fw-semibold text-dark">
                                    Room {i + 1}:
                                  </span>
                                  {Number(bookingData?.payload?.apiId) === 20 ? (
                                    // GRN: Fully / Partially / Non-refundable
                                    // per room (non-bundled rooms differ).
                                    <GrnRefundBadge rate={room} />
                                  ) : (
                                    <RefundBadge rate={room} />
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="hbp-summary-row">
                          <div className="hbp-summary-label">
                            <FaCalendarAlt className="me-2 text-primary" />
                            Check-in
                          </div>
                          <div className="hbp-summary-value">
                            {formatDateTime(payload.checkInDate)}
                          </div>
                        </div>
                        <div className="hbp-summary-row">
                          <div className="hbp-summary-label">
                            <FaCalendarAlt className="me-2 text-primary" />
                            Check-out
                          </div>
                          <div className="hbp-summary-value">
                            {formatDateTime(payload.checkOutDate)}
                          </div>
                        </div>
                        <div className="hbp-summary-row align-items-start">
                          <div className="hbp-summary-label">
                            <FaUsers className="me-2 text-primary" />
                            Guests
                          </div>
                          <div className="hbp-summary-value text-end">
                            {payload.rooms.map((room, i) => (
                              <div key={i} className="small">
                                Room {i + 1}: {room.adults} Adult
                                {room.adults > 1 ? "s" : ""}
                                {room.children
                                  ? `, ${room.children} Child${
                                      room.children > 1 ? "ren" : ""
                                    }`
                                  : ""}
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="hbp-summary-row align-items-start">
                          <div className="hbp-summary-label">
                            <FaUtensils className="me-2 text-primary" />
                            Meal Plan
                          </div>
                          <div className="hbp-summary-value text-end">
                            {selectedRate.map((room, i) => (
                              <div key={i} className="small">
                                Room {i + 1}: {room.mealPlan || "—"}
                              </div>
                            ))}
                          </div>
                        </div>
                      </Card.Body>
                    </Card>

                    {/* Price Details card — same hbp-price-card + hbp-summary-row
                        rows as Inhouse. */}
                    <Card className="shadow-sm rounded-3 border-0 hbp-price-card">
                      <Card.Header className="bg-light py-2">
                        <h6 className="mb-0 fw-bold">Price Details</h6>
                      </Card.Header>
                      <Card.Body className="p-3">
                        <div className="hbp-summary-row">
                          <div className="hbp-summary-label">Selling Price</div>
                          <div className="hbp-summary-value">
                            {formatPrice(totalPrice)}
                          </div>
                        </div>
                        {tourismDirhamsAmount > 0 && (
                          <div className="hbp-summary-row">
                            <div className="hbp-summary-label">
                              Tourism Dirhams
                            </div>
                            <div className="hbp-summary-value">
                              {formatPrice(tourismDirhamsAmount)}
                            </div>
                          </div>
                        )}
                        <hr className="my-2" />
                        <div className="hbp-summary-row fw-bold">
                          <div className="hbp-summary-label text-danger">
                            New Total
                          </div>
                          <div className="hbp-summary-value text-danger">
                            {formatPrice(newTotal)}
                          </div>
                        </div>
                        {/* GRN Payable-at-Hotel — the property collects this
                            at check-in on top of the booking total. Rendered
                            AFTER the New Total row (below the divider) so the
                            operator cannot read it as part of the total.
                            Formatted in the currency GRN quoted the charge in
                            (usually AED, occasionally the property's local
                            currency, which we then pass through untouched).
                            Absent for every non-GRN supplier and for GRN
                            rates that carry no property charge, so the
                            existing sidebar is unchanged in those cases. */}
                        {payableAtHotel && (
                          <div
                            className="mt-2 p-2 rounded"
                            style={{
                              background: "#fff4e5",
                              border: "1px solid #f0c78a",
                              color: "#7a4a00",
                            }}
                            title="Collected by the hotel at check-in. NOT part of the New Total shown above."
                          >
                            <div className="d-flex justify-content-between align-items-center small fw-bold">
                              <span>
                                Payable at Hotel
                                {payableAtHotel.description
                                  ? ` (${payableAtHotel.description})`
                                  : ""}
                              </span>
                              <span>
                                {payableAtHotel.amount != null
                                  ? `${payableAtHotel.currency || "AED"} ${payableAtHotel.amount.toLocaleString(
                                      undefined,
                                      {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      },
                                    )}`
                                  : "See details"}
                              </span>
                            </div>
                            <div
                              className="small mt-1"
                              style={{ opacity: 0.85 }}
                            >
                              Not included in the total &mdash; collected by
                              the hotel at check-in.
                            </div>
                          </div>
                        )}
                        {activeUserRole === "ADMIN" && (
                          <div className="hbp-summary-row mt-2">
                            <div className="hbp-summary-label text-muted small">
                              Total (incl. markup)
                            </div>
                            <div className="hbp-summary-value text-success fw-bold">
                              {formatPrice(totalPrice)}
                            </div>
                          </div>
                        )}
                      </Card.Body>
                    </Card>

                    {/* Quotation — under the Price Details it quotes, above
                        the booking-mode choice and Confirm Booking. */}
                    <QuotationPdfCard buildPayload={buildApiHotelQuotationPayload} />

                    {/* ATHARVA (apiId 3) ONLY: Vouchered vs Confirmed booking
                        choice per the HCreateBooking docs. Sits right above
                        the action bar so the operator picks the mode
                        immediately before hitting Confirm Booking.
                          "Book and Pay Now"        → VoucherBooking = true
                              (auto-vouchers; needs sufficient credit)
                          "Hold Room and Pay Later" → VoucherBooking = false
                              (confirmed hold; no balance needed; auto-cancels
                               if not vouchered before the time limit)
                        ATHARVA is gated on apiId===3; hold-capable APIs (see
                        HOLD_CAPABLE_API_IDS at the top of this file) get the
                        same picker, but only while the selected rate is still
                        inside its free-cancellation window. For those there is
                        no supplier hold endpoint, so:
                          "Book and Pay Now"        → books + deducts credit now
                          "Hold Room and Pay Later" → books the room now, credit
                              settles on the detail page's Reconfirm click; the
                              deadline job cancels it at the supplier if nobody
                              reconfirms in time.
                        Every other supplier gets the picker with "Book and
                        Pay Now" only, when all selected rooms are Available
                        (see showsBookingModePicker). */}
                    {showsBookingModePicker(bookingData) && (
                      <Card className="shadow-sm rounded-3 border-0 mt-3">
                        {/* <Card.Header className="bg-light py-2">
                          <h6 className="mb-0 fw-bold">Booking Mode</h6>
                        </Card.Header> */}
                        <Card.Body className="p-3">
                          {/* <div className="text-muted small mb-2 fw-bold">
                            Are you sure you want to continue with the
                            booking?
                          </div> */}
                          <Form.Label className="mb-2 fw-semibold">
                               Are you sure you want to continue with the booking?
                          </Form.Label>
                          <Form.Check
                            type="radio"
                            name="bookingMode"
                            id="booking-mode-voucher"
                            label="Book and Pay Now"
                            checked={bookingConfirmation === "Book & Voucher"}
                            onChange={() => {
                              setBookingConfirmation("Book & Voucher");
                              if (validationErrors.bookingMode) {
                                setValidationErrors((prev) => {
                                  const next = { ...prev };
                                  delete next.bookingMode;
                                  return next;
                                });
                              }
                            }}
                            className="mb-1"
                          />
                          {/* Only where the supplier supports a hold, never
                              on a non-refundable booking — see
                              offersHoldOption. */}
                          {offersHoldOption(bookingData) && (
                            <Form.Check
                              type="radio"
                              name="bookingMode"
                              id="booking-mode-hold"
                              label="Hold Room and Pay Later"
                              checked={
                                bookingConfirmation === "Hold & Book Later"
                              }
                              onChange={() => {
                                setBookingConfirmation("Hold & Book Later");
                                if (validationErrors.bookingMode) {
                                  setValidationErrors((prev) => {
                                    const next = { ...prev };
                                    delete next.bookingMode;
                                    return next;
                                  });
                                }
                              }}
                            />
                          )}
                          {validationErrors.bookingMode && (
                            <div className="text-danger small mt-2">
                              {validationErrors.bookingMode}
                            </div>
                          )}
                        </Card.Body>
                      </Card>
                    )}

                    <div className="hbp-action-bar mt-3 d-flex gap-2">
                      <Button
                        variant="outline-secondary"
                        onClick={() => navigate("/api-room-list")}
                        className="flex-grow-1"
                      >
                        Back
                      </Button>
                      <Button
                        variant="primary"
                        type="button"
                        className="flex-grow-1"
                        onClick={openPolicyConsent}
                        disabled={isSubmitting || noPaymentPathAvailable}
                        title={
                          noPaymentPathAvailable
                            ? "Booking cannot be completed — no payment method available for this agent."
                            : undefined
                        }
                      >
                        Confirm Booking
                      </Button>
                    </div>
                  </div>
                </Col>
              </Row>

              {/* Policy + T&C consent modal — shown after the on-page
                  Confirm Booking button, before the booking summary
                  modal. Cancellation policies come from the search-time
                  rate object (bookingData.selectedRate[i].cancellationPolicy)
                  since API-side hotels don't expose a /policies endpoint.
                  Mirrors HotelBookingPage's PolicyConsentModal. */}
              <Modal
                show={showPolicyModal}
                onHide={() => setShowPolicyModal(false)}
                centered
                backdrop="static"
                size="lg"
                scrollable
                dialogClassName="policy-modal"
              >
                <Modal.Header closeButton className="policy-modal-header">
                  <Modal.Title className="policy-modal-title">
                    Hotel Policies &amp; Terms
                  </Modal.Title>
                </Modal.Header>
                <Modal.Body className="policy-modal-body">
                  {/* Cancellation Policy — for a Non-Refundable rate the
                      supplier policy is suppressed and we render a fixed
                      "no refund" notice, matching Inhouse. */}
                  <section className="policy-section">
                    <h6 className="policy-section-title">
                      Cancellation Policy
                    </h6>
                    {Number(bookingData?.payload?.apiId) === 20 ? (
                      /* GRN: the VERIFIED (rechecked) policy per GRN's
                         checklist — Fully / Partially / Non-refundable,
                         "Free cancellation until … IST", penalty windows,
                         no-show fee. Bundled rate → ONE policy for all
                         rooms; non-bundled → one block PER ROOM, since
                         each room carries its own policy. */
                      grnIsBundledSelection(selectedRate) ? (
                        <GrnPolicyBlock
                          rate={selectedRate[0]}
                          chargesFrom
                          note={
                            selectedRate.length > 1
                              ? `Bundled rate — this cancellation policy applies to all ${selectedRate.length} rooms.`
                              : null
                          }
                        />
                      ) : (
                        selectedRate.map((slot, i) => (
                          <GrnPolicyBlock
                            key={i}
                            rate={slot}
                            chargesFrom
                            title={`Room ${i + 1}${slot?.roomCategory ? ` — ${slot.roomCategory}` : ""}`}
                            note="Non-bundled rate — each room has its own cancellation policy."
                          />
                        ))
                      )
                    ) : (() => {
                      // IWTX: the same plain words as the room list's modal,
                      // from the terms the price check returned. A rate
                      // without terms falls through to the rows below.
                      const iwtxSummaries =
                        Number(bookingData?.payload?.apiId) === 12
                          ? describeBooking(iwtxBookingTerms(bookingData, formatPrice))
                          : null;
                      if (iwtxSummaries) {
                        return iwtxSummaries.map(({ title, summary }, idx) => (
                          <CancellationSummary
                            key={idx}
                            title={title}
                            summary={summary}
                          />
                        ));
                      }
                      const anyNonRefundable = selectedRate.some(
                        (r) =>
                          r.nonRefundable === true ||
                          r.nonRefundable === "true" ||
                          r.nonRefundable === "Y",
                      );
                      if (anyNonRefundable) {
                        return (
                          <div className="policy-item">
                            <div
                              className="policy-text fw-bold"
                              style={{ color: "#dc2626" }}
                            >
                              Non Refundable
                            </div>
                            <div className="policy-text">
                              No refund will be provided if this booking is
                              cancelled.
                            </div>
                            <div className="policy-text">
                              100% cancellation charges apply from the time
                              of booking.
                            </div>
                          </div>
                        );
                      }
                      // When cancellation charges begin — the day after the
                      // SAME deadline the room headers show and the booking
                      // saves (deriveDeadlineDate: earliest across rooms);
                      // RateHawk keeps its exact UAE time. It takes the place
                      // of the supplier's "Free cancellation until …" row,
                      // which is dropped from every rate that has a deadline,
                      // and that rate's first charge band is moved to start
                      // on the same day ("From 06 Jun 2027 to …" → "From
                      // 05 Jun 2027 to …", "Valid 6/6/2027" → "6/5/2027").
                      const bookingDeadline = deriveDeadlineDate(selectedRate);
                      const chargesFrom = chargesFromLine(bookingDeadline);
                      // RateHawk rows state their exact UAE times and time
                      // zone in their own words: no date-only "Valid" line,
                      // charges in the display currency.
                      const ratehawkRows = Number(bookingData?.payload?.apiId) === 14;
                      // One RateHawk rate covers every room (one set of
                      // terms for the whole booking): listed once.
                      const policyRates = ratehawkRows ? selectedRate.slice(0, 1) : selectedRate;
                      const allPolicies = policyRates.flatMap((r) => {
                        const rows = r.cancellationPolicy || [];
                        return chargesFrom && resolveDeadlineDate(r)
                          ? alignFirstChargeBand(
                              rows.filter((p) => !isFreeCancellationRow(p)),
                              bookingDeadline,
                            )
                          : rows;
                      });
                      if (!chargesFrom && !allPolicies.length) {
                        return (
                          <div className="policy-empty">
                            No cancellation policy specified.
                          </div>
                        );
                      }
                      return (
                        <>
                          {chargesFrom && (
                            <div className="policy-item">
                              <div className="policy-text">{chargesFrom}</div>
                            </div>
                          )}
                          {allPolicies.map((p, idx) => (
                        <div key={idx} className="policy-item">
                          <div
                            className="policy-text"
                            style={{ whiteSpace: "pre-line" }}
                          >
                            {(ratehawkRows
                              ? ratehawkPolicyLine(p, formatPrice)
                              : stripPolicyHtml(p?.policyText)) || "—"}
                          </div>
                          {/* Read day-first like the deadline is
                              (parseSupplierDate), so a supplier's
                              "05/06/2027" is 5 Jun, never 6 May. */}
                          {!ratehawkRows && (p?.fromDate || p?.toDate) && (
                            <div className="policy-meta">
                              Valid{" "}
                              {p?.fromDate
                                ? (parseSupplierDate(p.fromDate) || new Date(p.fromDate)).toLocaleDateString()
                                : "—"}
                              {" – "}
                              {p?.toDate
                                ? (parseSupplierDate(p.toDate) || new Date(p.toDate)).toLocaleDateString()
                                : "—"}
                            </div>
                          )}
                        </div>
                          ))}
                        </>
                      );
                    })()}
                  </section>

                  {/* ── GRN-only extras · mirrors /api-room-list policies
                      modal (Payable at Hotel, Other Inclusions, Rate
                      Comments). All three blocks read from the same rate
                      fields that ExternalApiRoomList.jsx renders — the
                      values ride on selectedRate[i] from the availability
                      response and were preserved through the room-list →
                      booking-page sessionStorage handoff. Rendered only
                      for apiId=20 (GRN); each block skips itself when its
                      source is empty, so a GRN rate with no
                      inclusions/comments won't show empty headings. ── */}
                  {Number(bookingData?.payload?.apiId) === 20 && (
                    <>
                      {/* Payable at Hotel — reuses the derived payableAtHotel
                          summary already computed at the top of the file. */}
                      {payableAtHotel && (
                        <section className="policy-section">
                          <h6 className="policy-section-title">
                            Payable at Hotel
                          </h6>
                          <div className="policy-item">
                            <div className="policy-text">
                              {payableAtHotel.description
                                ? `${payableAtHotel.description} `
                                : ""}
                              {payableAtHotel.amount != null && (
                                <strong>
                                  {payableAtHotel.currency || "AED"}{" "}
                                  {Number(payableAtHotel.amount).toLocaleString(
                                    undefined,
                                    {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    },
                                  )}
                                </strong>
                              )}
                            </div>
                          </div>
                        </section>
                      )}

                      {/* Other Inclusions — free WiFi / breakfast add-ons /
                          parking / etc from rate.other_inclusions. Deduped
                          across all rooms so identical entries only render
                          once. */}
                      {(() => {
                        const inclusions = new Set();
                        (selectedRate || []).forEach((r) => {
                          (r?.otherInclusions || []).forEach((inc) => {
                            const text = stripPolicyHtml(
                              typeof inc === "string" ? inc : String(inc ?? ""),
                            ).trim();
                            if (text) inclusions.add(text);
                          });
                        });
                        if (inclusions.size === 0) return null;
                        return (
                          <section className="policy-section">
                            <h6 className="policy-section-title">
                              Other Inclusions
                            </h6>
                            {Array.from(inclusions).map((text, idx) => (
                              <div key={idx} className="policy-item">
                                <div
                                  className="policy-text"
                                  style={{ whiteSpace: "pre-line" }}
                                >
                                  {text}
                                </div>
                              </div>
                            ))}
                          </section>
                        );
                      })()}

                      {/* Rate Comments — GRN's rate_comments object:
                          comments, mealplan, pax_comments, remarks,
                          MandatoryTax. Any of the five keys may be missing
                          or blank; only populated ones render, and
                          identical (label + value) pairs across rooms
                          collapse to a single row. */}
                      {(() => {
                        const entryDefs = [
                          { key: "comments", label: "Comments" },
                          { key: "mealplan", label: "Meal Plan" },
                          { key: "pax_comments", label: "Pax Comments" },
                          { key: "remarks", label: "Remarks" },
                          { key: "MandatoryTax", label: "Mandatory Tax" },
                        ];
                        const seen = new Map();
                        (selectedRate || []).forEach((r) => {
                          const rc = r?.rateComments;
                          if (!rc || typeof rc !== "object") return;
                          entryDefs.forEach(({ key, label }) => {
                            const raw = rc[key];
                            const rawStr =
                              typeof raw === "string"
                                ? raw
                                : raw == null
                                ? ""
                                : String(raw);
                            if (!rawStr.trim()) return;
                            const text = stripPolicyHtml(rawStr).trim();
                            if (!text) return;
                            const dedupeKey = `${key}::${text}`;
                            if (!seen.has(dedupeKey))
                              seen.set(dedupeKey, { label, text });
                          });
                        });
                        if (seen.size === 0) return null;
                        return (
                          <section className="policy-section">
                            <h6 className="policy-section-title">
                              Rate Comments
                            </h6>
                            {Array.from(seen.values()).map(
                              ({ label, text }, idx) => (
                                <div key={idx} className="policy-item">
                                  <div
                                    className="policy-text"
                                    style={{ whiteSpace: "pre-line" }}
                                  >
                                    <strong>{label}:</strong> {text}
                                  </div>
                                </div>
                              ),
                            )}
                          </section>
                        );
                      })()}
                    </>
                  )}

                  {/* Terms & Conditions — external suppliers don't return
                      T&C through the search response. Kept as a section so
                      the modal shape matches Inhouse; shows an "unspecified"
                      note rather than an empty area. */}
                  <section className="policy-section policy-section-last">
                    <h6 className="policy-section-title">
                      Terms &amp; Conditions
                    </h6>
                    <div className="policy-empty">
                      Standard supplier terms &amp; conditions apply. Please
                      contact your account manager for the current terms.
                    </div>
                  </section>
                </Modal.Body>
                <Modal.Footer className="policy-modal-footer">
                  <Form.Check
                    type="checkbox"
                    id="api-policy-accept"
                    className="me-auto policy-accept-check"
                    label="I have read and accept the policies and terms & conditions"
                    checked={policyAccepted}
                    onChange={(e) => setPolicyAccepted(e.target.checked)}
                  />
                  <Button
                    variant="outline-secondary"
                    size="sm"
                    onClick={() => setShowPolicyModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!policyAccepted}
                    onClick={() => {
                      setShowPolicyModal(false);
                      handleSubmit();
                    }}
                  >
                    Proceed
                  </Button>
                </Modal.Footer>
              </Modal>

              {/* Confirmation modal — same confirm-booking-modal shell +
                  layout as Inhouse. */}
              <Modal
                show={showConfirmModal}
                onHide={() => setShowConfirmModal(false)}
                centered
                backdrop="static"
                dialogClassName="confirm-booking-modal"
              >
                <Modal.Header
                  closeButton
                  className="bg-primary text-white py-2"
                  style={{ borderBottom: "none" }}
                >
                  <Modal.Title className="fw-semibold d-flex align-items-center">
                    <FaHotel className="me-2" /> Confirm Your Booking
                  </Modal.Title>
                </Modal.Header>
                <Modal.Body className="px-3 py-2 bg-light">
                  {pendingPayload && (
                    <div className="border rounded-3 bg-white shadow-sm p-2">
                      <div className="mb-2">
                        <p className="mb-0 d-flex align-items-center flex-wrap">
                          <span className="fw-bold text-primary fs-5">
                            {displayHotelName(pendingPayload.hotelName)}
                          </span>
                          {pendingPayload.address && (
                            <span className="text-muted small ms-1">
                              , {pendingPayload.address}
                            </span>
                          )}
                        </p>
                      </div>

                      <hr className="my-2" />

                      <Row className="gy-1">
                        <Col xs={6}>
                          <p className="mb-1">
                            <strong>Check-In:</strong>
                            <br />
                            <span className="text-dark">
                              {formatDateTime(pendingPayload.checkInDate)}
                            </span>
                          </p>
                        </Col>
                        <Col xs={6}>
                          <p className="mb-1">
                            <strong>Check-Out:</strong>
                            <br />
                            <span className="text-dark">
                              {formatDateTime(pendingPayload.checkOutDate)}
                            </span>
                          </p>
                        </Col>
                        <Col xs={6}>
                          <p className="mb-1">
                            <strong>Rooms:</strong>{" "}
                            {pendingPayload.rooms.length}
                          </p>
                        </Col>
                        <Col xs={6}>
                          <p className="mb-1">
                            <strong>Nights:</strong> {pendingPayload.nights}
                          </p>
                        </Col>

                        {/* Room category + meal plan — same WHAT-am-I-booking
                            info that the per-room Accordion.Header shows in
                            the Guest Details section. pendingPayload.rooms
                            already carries per-room roomCategory / mealPlan
                            copied from the selected rate at submit time. */}
                        {pendingPayload.rooms.map((s, i) => (
                          <React.Fragment key={i}>
                            <Col xs={6}>
                              <p className="mb-1">
                                <strong>Room Category:</strong>
                                <br />
                                <span className="text-dark">
                                  {pendingPayload.rooms.length > 1
                                    ? `Room ${s.roomNo ?? i + 1} - `
                                    : ""}
                                  {s.roomCategory || "—"}
                                </span>
                              </p>
                            </Col>
                            <Col xs={6}>
                              <p className="mb-1">
                                <strong>Meal Plan:</strong>
                                <br />
                                <span className="text-dark">
                                  {s.mealPlan || "—"}
                                </span>
                              </p>
                            </Col>
                          </React.Fragment>
                        ))}

                        {/* Lead Passenger — uses the lead guest captured into
                            primaryGuest at submit time. Only shown when there
                            is a usable name; gracefully hides on empty. */}
                        {(() => {
                          const lp = pendingPayload?.primaryGuest;
                          if (!lp) return null;
                          const fullName = [
                            lp.salutation,
                            lp.firstName,
                            lp.middleName,
                            lp.lastName,
                          ]
                            .filter((p) => p && String(p).trim() !== "")
                            .join(" ");
                          if (!fullName) return null;
                          return (
                            <Col xs={12}>
                              <p className="mb-1">
                                <strong>Lead Passenger:</strong>
                                <br />
                                <span className="text-dark">{fullName}</span>
                              </p>
                            </Col>
                          );
                        })()}

                        {/* Cancellation block — for Non-Refundable rates the
                            deadline doesn't apply at all, so we render a clear
                            "no refund" notice instead. The rate's refundability
                            takes precedence over the Hotel Cancellation Policy
                            (also overridden in the Policies modal below).
                            Payment Mode badge sits in a paired md=6 column so
                            the two read as one row (deadline left, mode right)
                            on tablet+, and stack cleanly on mobile. */}
                        {Number(bookingData?.payload?.apiId) === 20 ? (
                          /* GRN: show the VERIFIED policy PER ROOM. A
                             non-bundled booking can mix a non-refundable
                             Room 1 with a fully refundable Room 2 — the
                             old any-room flag showed only "Non-refundable"
                             for the whole booking. Bundled → one block. */
                          <Col xs={12} md={6}>
                            {grnIsBundledSelection(selectedRate) ? (
                              <GrnPolicyBlock
                                rate={selectedRate[0]}
                                compact
                                note={
                                  selectedRate.length > 1
                                    ? `Applies to all ${selectedRate.length} rooms (bundled rate).`
                                    : null
                                }
                              />
                            ) : (
                              selectedRate.map((slot, i) => (
                                <GrnPolicyBlock
                                  key={i}
                                  rate={slot}
                                  compact
                                  title={`Room ${i + 1}${slot?.roomCategory ? ` — ${slot.roomCategory}` : ""}`}
                                />
                              ))
                            )}
                          </Col>
                        ) : isNonRefundableRate ? (
                          <Col xs={12} md={6}>
                            <div
                              className="p-2 rounded border"
                              style={{
                                borderColor: "#dc2626",
                                background: "#fef2f2",
                              }}
                            >
                              <p
                                className="mb-1 fw-bold"
                                style={{ color: "#dc2626" }}
                              >
                                Non-refundable
                              </p>
                              <p className="mb-1 text-dark small">
                                No refund will be provided if this booking is
                                cancelled.
                              </p>
                              <p className="mb-0 text-dark small">
                                100% cancellation charges apply from the time of
                                booking.
                              </p>
                            </div>
                          </Col>
                        ) : (
                          cancellationDeadline && (
                            <Col xs={12} md={6}>
                              <p className="mb-1">
                                <strong>Cancellation Deadline:</strong>
                                <br />
                                <span className="text-dark">
                                  {/* "20 Dec 2026, 04:00 AM (UAE)" for RateHawk's
                                      exact time, "…, 11:59 PM (UAE)" otherwise. */}
                                  {formatResolvedDeadline(cancellationDeadline)}
                                </span>
                                {isOutsideDeadline ? (
                                  <span
                                    className="badge bg-danger ms-2"
                                    style={{ fontSize: "0.7rem" }}
                                  >
                                    Passed
                                  </span>
                                ) : (
                                  <span
                                    className="badge bg-success ms-2"
                                    style={{ fontSize: "0.7rem" }}
                                  >
                                    Refundable until this date
                                  </span>
                                )}
                              </p>
                            </Col>
                          )
                        )}

                        {/* Payment Mode — small badge beside the cancellation
                            deadline / non-refundable notice. Shown for either
                            refundable branch so the user re-confirms which
                            method will be used before submitting. */}
                        {(isNonRefundableRate ||
                          cancellationDeadline ||
                          Number(bookingData?.payload?.apiId) === 20) && (
                          <Col
                            xs={12}
                            md={6}
                            className="d-flex align-items-start justify-content-md-end"
                          >
                            <p className="mb-1">
                              <strong>Payment Mode:</strong>
                              <br />
                              <span
                                className="badge bg-success"
                                style={{ fontSize: "0.75rem" }}
                              >
                                {paymentMode === "CREDITLIMIT"
                                  ? "Credit Limit"
                                  : paymentMode === "CARD"
                                    ? "Online Payment"
                                    : paymentMode === "CASH"
                                      ? "Cash"
                                      : paymentMode || "—"}
                              </span>
                            </p>
                          </Col>
                        )}

                        <Col xs={12}>
                          {/* Selling price — the figure every login may see,
                              so it is shown to all. Matches the Price Details
                              sidebar, where "Selling Price" is ungated. */}
                          <div className="p-2 rounded bg-white border mt-2">
                            <div className="d-flex justify-content-between align-items-center">
                              <h6 className="mb-0 text-muted">Selling Price</h6>
                              <h5 className="mb-0 text-success fw-bold">
                                {formatPrice(totalPrice)}{" "}
                                <span className="text-muted small fw-normal">
                                  for {pendingPayload.rooms.length}{" "}
                                  {pendingPayload.rooms.length > 1
                                    ? "rooms"
                                    : "room"}
                                </span>
                              </h5>
                            </div>
                          </div>

                          {/* Payable — the internal total, so ADMIN only. It
                              used to show for every login while the selling
                              price above was admin-gated, which is the
                              opposite of the sidebar and led an agent's
                              confirm dialog with an internal label. */}
                          {isAdmin && (
                            <div className="p-2 rounded bg-white border mt-2 d-flex justify-content-between align-items-center">
                              <h6 className="mb-0 fw-bold">Payable</h6>
                              <h5 className="mb-0 fw-bold">
                                {formatPrice(newTotal)}{" "}
                                <span className="text-muted small fw-normal">
                                  for {pendingPayload.rooms.length}{" "}
                                  {pendingPayload.rooms.length > 1
                                    ? "rooms"
                                    : "room"}
                                </span>
                              </h5>
                            </div>
                          )}
                        </Col>
                      </Row>

                      <div className="mt-1 p-2 bg-white border rounded">
                        <h6 className="fw-bold mb-1">Rate Split</h6>
                        <div className="d-flex justify-content-between">
                          <span>Selling Price</span>
                          <span>{formatPrice(totalPrice)}</span>
                        </div>
                        <hr className="my-1" />
                        <div className="d-flex justify-content-between fw-bold">
                          <span>Total (Selling)</span>
                          <span>{formatPrice(totalPrice)}</span>
                        </div>
                        {payableAtHotel && (
                          <>
                            <hr className="my-1" />
                            <div
                              className="d-flex justify-content-between small mt-1"
                              style={{ color: "#7a4a00" }}
                              title="Collected by the hotel at check-in. NOT part of the total above."
                            >
                              <span>
                                + Payable at Hotel
                                {payableAtHotel.description
                                  ? ` (${payableAtHotel.description})`
                                  : ""}
                              </span>
                              <span className="fw-bold">
                                {payableAtHotel.amount != null
                                  ? `${payableAtHotel.currency || "AED"} ${payableAtHotel.amount.toLocaleString(
                                      undefined,
                                      {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      },
                                    )}`
                                  : "see details"}
                              </span>
                            </div>
                            <div
                              className="small"
                              style={{ color: "#7a4a00", opacity: 0.8 }}
                            >
                              Collected by the hotel at check-in &mdash; not
                              included in the total above.
                            </div>
                          </>
                        )}
                      </div>

                      <div className="mt-1 p-2 bg-white border rounded d-flex align-items-center">
                        <span
                          className="me-2 d-inline-flex align-items-center justify-content-center"
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: "50%",
                            background: "#16a34a",
                            color: "#fff",
                            fontSize: "0.7rem",
                            fontWeight: 700,
                            lineHeight: 1,
                          }}
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                        <span className="small text-dark">
                          Hotel policies and terms &amp; conditions accepted
                        </span>
                      </div>

                      <div className="mt-1 text-center">
                        <p className="text-muted small mb-0">
                          Please review the booking details carefully before
                          confirming.
                        </p>
                      </div>
                    </div>
                  )}
                </Modal.Body>

                <Modal.Footer className="bg-light border-0 d-flex justify-content-between">
                  <Button
                    variant="outline-secondary"
                    onClick={() => setShowConfirmModal(false)}
                    disabled={isSubmitting}
                  >
                    <i className="bi bi-x-circle me-1"></i> Cancel
                  </Button>
                  <Button
                    variant="primary"
                    onClick={confirmBooking}
                    disabled={isSubmitting}
                    className="px-4 fw-semibold"
                  >
                    {isSubmitting ? (
                      <>
                        <span
                          className="spinner-border spinner-border-sm me-2"
                          role="status"
                        ></span>
                        Processing...
                      </>
                    ) : (
                      <>
                        <i className="bi bi-check-circle me-1"></i> Confirm
                      </>
                    )}
                  </Button>
                </Modal.Footer>
              </Modal>

{/* ── Duplicate-booking modal ──
    Opened when the backend replies status="DUPLICATE"
    (GRN error code 6000). Read-only acknowledgement; the
    operator dismisses and goes to check the existing booking.
    No retry action here on purpose. */}
<Modal
  show={showDuplicateModal}
  onHide={() => setShowDuplicateModal(false)}
  centered
  backdrop="static"
>
  <Modal.Header closeButton>
    <Modal.Title>
      <i className="bi bi-exclamation-triangle-fill text-warning me-2"></i>
      Duplicate Booking
    </Modal.Title>
  </Modal.Header>

  <Modal.Body>
    <p className="mb-2">{duplicateMessage}</p>

    <p className="text-muted small mb-0">
      Please check the Hotel Bookings list for the existing
      reservation before retrying.
    </p>
  </Modal.Body>

  <Modal.Footer>
    <Button
      variant="outline-secondary"
      onClick={() => setShowDuplicateModal(false)}
    >
      Close
    </Button>

    <Button
      variant="primary"
      onClick={() => {
        setShowDuplicateModal(false);
        navigate("/booking-details/hotel-booking-list");
      }}
    >
      View Bookings
    </Button>
  </Modal.Footer>
</Modal>
              {/* ── Insufficient credit + card disabled → block booking ──
                  Shown when the agent has no available credit AND the
                  AgentView "Allow Card payment mode" toggle is off. There
                  is no payment path open, so the booking is turned away. */}
              <Modal
                show={showNoPaymentPathModal}
                onHide={() => setShowNoPaymentPathModal(false)}
                centered
              >
                <Modal.Header closeButton>
                  <Modal.Title>Booking Cannot Be Completed</Modal.Title>
                </Modal.Header>
                <Modal.Body className="text-center py-4">
                  <p className="mb-2 text-dark">
                    Sorry — this booking can't be completed because the agent
                    has no available credit and{" "}
                    <strong>Card payment is not enabled</strong> for this
                    account.
                  </p>
                  <p className="mb-0 text-muted small">
                    Please top up the agent's credit limit, or ask an
                    administrator to enable Card payment on the agent's
                    profile, then try again.
                  </p>
                  <div className="mt-3">
                    <div className="text-muted small">Payable amount</div>
                    <div className="fs-4 fw-bold text-dark">
                      {formatPrice(insufficientAmount)}
                    </div>
                  </div>
                </Modal.Body>
                <Modal.Footer className="justify-content-center border-0">
                  <Button
                    variant="secondary"
                    onClick={() => setShowNoPaymentPathModal(false)}
                  >
                    OK
                  </Button>
                </Modal.Footer>
              </Modal>

              {/* ── Insufficient credit → online payment required ──
                  Shows payable amount with Pay (green) / Cancel (red).
                  Pay opens the gateway picker below. */}
              <Modal
                show={showInsufficientModal}
                onHide={() => setShowInsufficientModal(false)}
                centered
              >
                <Modal.Header closeButton>
                  <Modal.Title>Online Payment Required</Modal.Title>
                </Modal.Header>
                <Modal.Body className="text-center py-4">
                  <p className="mb-2 text-muted">
                    The agent's available credit is insufficient for this
                    booking. You need to proceed with{" "}
                    <strong>online payment</strong>.
                  </p>
                  <div className="mt-3">
                    <div className="text-muted small">Payable amount</div>
                    <div className="fs-4 fw-bold text-dark">
                      {formatPrice(insufficientAmount)}
                    </div>
                  </div>
                </Modal.Body>
                <Modal.Footer className="justify-content-center border-0">
                  <Button
                    variant="danger"
                    onClick={() => setShowInsufficientModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="success"
                    onClick={() => {
                      setShowInsufficientModal(false);
                      setSelectedGateway("");
                      setShowGatewayModal(true);
                    }}
                  >
                    Pay
                  </Button>
                </Modal.Footer>
              </Modal>

              {/* ── Select payment gateway ──
                  Currently CC Avenue only; the list is a top-level
                  constant so adding another wired gateway later is a
                  one-line change. Proceed navigates to
                  /payment/ccavenue-redirect, which posts the booking
                  payload to /api/payment/ccavenue/initiate and hands off
                  to CC Avenue's hosted billing page. */}
              <Modal
                show={showGatewayModal}
                onHide={() => setShowGatewayModal(false)}
                centered
              >
                <Modal.Header closeButton>
                  <Modal.Title>Select Payment Gateway</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                  <p className="text-muted small mb-3">
                    Choose a gateway to enter your card details.
                  </p>
                  <div className="pg-option-list">
                    {PAYMENT_GATEWAYS.map((g) => {
                      const isSelected = selectedGateway === g.id;
                      return (
                        <label
                          key={g.id}
                          htmlFor={`gw-${g.id}`}
                          className={`pg-option${
                            isSelected ? " pg-option-selected" : ""
                          }`}
                        >
                          <input
                            type="radio"
                            name="payment-gateway"
                            id={`gw-${g.id}`}
                            className="pg-option-input"
                            checked={isSelected}
                            onChange={() => setSelectedGateway(g.id)}
                          />
                          <span
                            className="pg-option-radio"
                            aria-hidden="true"
                          />
                          {g.id === "ccavenue" && (
                            <img
                              src={`${process.env.PUBLIC_URL}/ccavanue.png`}
                              alt="CC Avenue"
                              className="pg-option-logo"
                            />
                          )}
                        </label>
                      );
                    })}
                  </div>
                </Modal.Body>
                <Modal.Footer className="border-0">
                  <Button
                    variant="secondary"
                    onClick={() => setShowGatewayModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="success"
                    disabled={!selectedGateway}
                    onClick={() => {
                      setShowGatewayModal(false);
                      // Payload the resume flow / gateway needs.
                      // paymentMode is flipped to "ONLINE" so the Booking
                      // List can label the row correctly (mirrors the
                      // Inhouse HotelBookingPage — the online-payment
                      // branch sends "ONLINE").
                      const onlinePayload = {
                        ...pendingPayload,
                        paymentMode: "ONLINE",
                      };

                      // CC Avenue: real billing-page redirect. The
                      // backend's /initiate stores the payload alongside
                      // the transaction row and /finalize replays it
                      // after payment, so no sessionStorage is needed —
                      // if the browser tab dies mid-payment the booking
                      // can still be recovered from the transaction row.
                      if (selectedGateway === "ccavenue") {
                        const guest = onlinePayload?.primaryGuest;
                        const billingName = guest
                          ? [guest.firstName, guest.lastName]
                              .filter(Boolean)
                              .join(" ")
                          : "";
                        navigate("/payment/ccavenue-redirect", {
                          state: {
                            amountLabel: formatPrice(insufficientAmount),
                            billingName,
                            returnTo: location.pathname,
                            bookingPayload: onlinePayload,
                          },
                        });
                      }
                    }}
                  >
                    Proceed to Pay
                  </Button>
                </Modal.Footer>
              </Modal>

              {/* Duplicate-booking modal — opened when the backend replies
                  status="DUPLICATE" (GRN error code 6000). Read-only
                  acknowledgement; the operator dismisses and goes to check
                  the existing booking. No retry action here on purpose. */}
              <Modal
                show={showDuplicateModal}
                onHide={() => setShowDuplicateModal(false)}
                centered
                backdrop="static"
              >
                <Modal.Header closeButton>
                  <Modal.Title>
                    <i className="bi bi-exclamation-triangle-fill text-warning me-2"></i>
                    Duplicate Booking
                  </Modal.Title>
                </Modal.Header>
                <Modal.Body>
                  <p className="mb-2">{duplicateMessage}</p>
                  <p className="text-muted small mb-0">
                    Please check the Hotel Bookings list for the existing
                    reservation before retrying.
                  </p>
                </Modal.Body>
                <Modal.Footer>
                  <Button
                    variant="outline-secondary"
                    onClick={() => setShowDuplicateModal(false)}
                  >
                    Close
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setShowDuplicateModal(false);
                      navigate("/booking-details/hotel-booking-list");
                    }}
                  >
                    View Bookings
                  </Button>
                </Modal.Footer>
              </Modal>
            </Form>
          </Container>
        </main>
      </div>

      {/* ── Post-payment finalize overlay ──
          Visible only while the backend is creating the paid-for booking
          after a successful CC Avenue return. Backdrop is fully opaque
          and non-dismissable so the operator physically cannot click on
          anything else, and the beforeunload effect above adds the
          browser's own confirm dialog if they try to close the tab or
          refresh. Cleared automatically in the finally block of
          finalizeAfterCCAvenue, whether the create succeeded or errored. */}
      {isFinalizingPayment && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-live="assertive"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 20000,
            background: "rgba(15, 23, 42, 0.75)",
            backdropFilter: "blur(2px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 12,
              padding: "2rem 1.75rem",
              maxWidth: 440,
              width: "100%",
              textAlign: "center",
              boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
            }}
          >
            <Spinner
              animation="border"
              variant="success"
              role="status"
              style={{ width: 48, height: 48, marginBottom: 16 }}
            />
            <h5 className="fw-bold mb-2" style={{ color: "#0f172a" }}>
              Payment successful — creating your booking
            </h5>
            <p className="text-muted mb-3" style={{ fontSize: 14 }}>
              Please <strong>do not close this window, refresh the page, or
              press the back button</strong> until you see the confirmation.
            </p>
            <div
              className="small"
              style={{
                color: "#b45309",
                background: "#fef3c7",
                border: "1px solid #fde68a",
                borderRadius: 8,
                padding: "8px 12px",
              }}
            >
              This usually takes just a few seconds.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ApiBookingPageForHotels;
