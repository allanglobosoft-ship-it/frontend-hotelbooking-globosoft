import React, { useEffect, useMemo, useState } from "react";
import {
  Card,
  Row,
  Col,
  Form,
  Button,
  Badge,
  Spinner,
  Alert,
  Modal,
} from "react-bootstrap";
import {
  FaUsers,
  FaPlaneDeparture,
  FaSuitcase,
  FaCheckCircle,
  FaExclamationTriangle,
  FaShoppingCart,
  FaArrowLeft,
  FaInfoCircle,
  FaUserTie,
  FaCalendarAlt,
} from "react-icons/fa";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import Sidebar from "../../../components/Sidebar";
import TopBar from "../../../components/TopBar";
import axiosInstance from "../../../components/AxiosInstance";
import QuotationPdfCard from "../../../components/quotation/QuotationPdfCard";
import {
  checkedBaggageText,
  journeyLegs,
  refundBadgeText,
  refundInfo,
  tripTypeOf,
} from "../../../utils/flightDisplay";
import { fetchCountryOptions } from "../../../utils/countryOptions";
import {
  emptyTravelDocs,
  passportRequired,
  repeatedPassports,
  travelDocErrors,
  travelDocPayload,
  tripEndDate,
} from "../../../utils/flightTravelDocs";
import { sumAmounts } from "../../../utils/flightExtras";
import useFlightExtras from "../../../hooks/useFlightExtras";
import FlightExtrasCard from "./FlightExtrasCard";
import FlightTravelDocFields from "./FlightTravelDocFields";
// Reuses HotelBookingPage's right-sidebar classes (.hbp-sticky-summary,
// .hbp-summary-row/-label/-value, .hbp-price-card, .hbp-action-bar) so the
// flight and hotel booking pages' summary sidebars look like one product —
// same pattern FlightSearch.jsx already uses for HotelSearch.css.
import "../../../styles/HotelBookingPage.css";

// Fixed localStorage key used by FlightBestPriceCheck to hand off the
// selected fare payload across the new-tab boundary. MUST match the
// constant of the same name in FlightBestPriceCheck.jsx.
const FBP_PAYLOAD_STORAGE_KEY = "fbp:pendingPayload";

/*
 * FlightBookPage — /new-booking/flightBookPage
 *
 * Reached from the "Book Now" button on /new-booking/flightBestPriceCheck.
 * The selected fare, flight recommendation and passenger counts arrive via
 * React Router state.
 *
 * Layout mirrors HotelBookingPage's shape (two-column with a sticky Trip
 * Total on the right) so the two flows feel coherent, but the passenger
 * card is closer to the reference screenshot the user shared: one card per
 * passenger, Salutation / First / Middle / Last / Contact / Email / Gender
 * / DOB / Address per adult. Children and infants get the same card minus
 * the contact/email fields — those are always collected on the primary
 * (first adult) guest per booking convention. Passport and frequent flyer
 * details are on every card (FlightTravelDocFields).
 *
 * Submit → POST /api/amadeus/bookFlight. On success: modal shows the
 * PNR record locator. On failure: inline alert with the Amadeus error.
 */

const SALUTATIONS = ["Mr", "Mrs", "Ms", "Miss", "Master", "Dr"];
const GENDERS = ["Male", "Female", "Other"];

const emptyPassenger = (type, nationality) => ({
  ...emptyTravelDocs,
  nationality, // as chosen on the search page; can be changed per passenger
  salutation: "",
  firstName: "",
  middleName: "",
  lastName: "",
  contactNumber: "",
  email: "",
  gender: "",
  dateOfBirth: "",
  address: "",
  type, // ADT / CHD / INF
});

/** Amadeus PTC → human label used in card headings. */
const paxLabel = (type, ordinal) => {
  if (type === "CHD") return `Child (Passenger ${ordinal})`;
  if (type === "INF") return `Infant (Passenger ${ordinal})`;
  return `Adult (Passenger ${ordinal})`;
};

/** Amadeus salutation → PNR-title (2-4 upper-case letters). */
const salutationToTitle = (s) => {
  if (!s) return "";
  const m = String(s).trim().toUpperCase();
  if (m === "MASTER") return "MSTR";
  return m;
};

const fmtAmount = (v) => {
  if (v == null || v === "") return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
};

const parseIso = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

const fmtWeekdayDate = (iso) => {
  const d = parseIso(iso);
  if (!d) return "—";
  return d.toLocaleDateString([], {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const fmtTime = (iso) => {
  const d = parseIso(iso);
  if (!d) return "—";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
};

const TRIP_LABELS = { ONE_WAY: "One way", ROUND_TRIP: "Return", MULTI_CITY: "Multi-city" };

const FlightBookPage = () => {
  const location = useLocation();
  const navigate = useNavigate();

  // "Book Now" now opens this page in a NEW tab (see FlightBestPriceCheck),
  // so the fare payload can't travel via React Router in-memory state —
  // a fresh tab has no access to it. It's stashed in localStorage under a
  // fixed key by the opener; we read it once on mount as a fallback for
  // whichever field location.state doesn't have. The useEffect below
  // removes the entry once so it doesn't leak into an unrelated visit.
  const storedPayload = useMemo(() => {
    try {
      const raw = localStorage.getItem(FBP_PAYLOAD_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.removeItem(FBP_PAYLOAD_STORAGE_KEY);
    } catch (e) {
      /* ignore — nothing to clean up if storage is unavailable */
    }
  }, []);

  const rec = location.state?.rec || storedPayload?.rec || null;
  const fare = location.state?.fare || storedPayload?.fare || null;
  const chosenFamily = location.state?.selectedFamily || storedPayload?.selectedFamily || null;
  const pax = location.state?.pax || storedPayload?.pax || { adult: 1, children: 0, infant: 0 };
  const nationality = location.state?.nationality || storedPayload?.nationality || null;
  // agentId flows in via router state or the URL query — used to stamp
  // the persisted flight_booking row for the agent booking list.
  const searchParams = new URLSearchParams(location.search);
  const agentId = location.state?.agentId
    || storedPayload?.agentId
    || searchParams.get("agentId")
    || "";

  const adultCount = Math.max(1, Number(pax.adult ?? 1) || 1);
  const childrenCount = Math.max(0, Number(pax.children ?? 0) || 0);
  const infantCount = Math.max(0, Number(pax.infant ?? 0) || 0);

  // ── Passenger form state ─────────────────────────────────────────────
  const [passengers, setPassengers] = useState(() => {
    const list = [];
    for (let i = 0; i < adultCount; i++) list.push(emptyPassenger("ADT", nationality));
    for (let i = 0; i < childrenCount; i++) list.push(emptyPassenger("CHD", nationality));
    for (let i = 0; i < infantCount; i++) list.push(emptyPassenger("INF", nationality));
    return list;
  });
  const needsPassport = useMemo(() => passportRequired(rec), [rec]);
  const tripEnd = useMemo(() => tripEndDate(rec), [rec]);

  // First page of the country list, shared by every passenger's dropdowns.
  // Typing searches the rest, so a failed load still leaves them usable.
  const [countries, setCountries] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetchCountryOptions()
      .then((options) => { if (!cancelled) setCountries(options); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Seats, meals, assistance and priced add-ons. All optional, none preselected.
  const extras = useFlightExtras(rec);

  // ── Customer form state ──────────────────────────────────────────────
  // The customer is who's BOOKING the flight — may differ from the
  // travellers themselves (common when an agent books for a client).
  // When "sameAsPrimary" is true, the fields are grayed out and the
  // primary passenger's contact + name are used for the booking record.
  const [customer, setCustomer] = useState({
    sameAsPrimary: true,
    firstName: "",
    lastName: "",
    email: "",
    contactNumber: "",
    address: "",
    company: "",
    taxId: "",
  });

  // ── Payment form state ───────────────────────────────────────────────
  // Credit limit only. Nothing in the flight flow charges a card yet, so the
  // page does not ask for one.
  const [payment, setPayment] = useState({
    mode: "CREDITLIMIT",
    transactionReference: "",
  });
  const setPaymentField = (key, value) =>
    setPayment((p) => ({ ...p, [key]: value }));

  // Same /api/agent-credit-limit figure the hotel booking page uses.
  const [agentAvailableBalance, setAgentAvailableBalance] = useState(null);
  const [balanceUnknown, setBalanceUnknown] = useState(false);
  // Set when the server refused the booking for too little credit.
  const [creditShortfall, setCreditShortfall] = useState(null); // { needed, available }

  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState(null);
  const [confirmation, setConfirmation] = useState(null); // { pnr, warnings[] }
  // Amadeus's new price when it differs from the accepted one, until the
  // agent answers; then the price they agreed to.
  const [priceOffer, setPriceOffer] = useState(null); // { total, currency }
  const [agreedTotal, setAgreedTotal] = useState(null);
  // A new price is a different fare. Amadeus gives only its price here, so the
  // family, refund and baggage terms of the fare chosen earlier no longer apply.
  const isNewFare = agreedTotal != null;
  const selectedFamily = isNewFare ? null : chosenFamily;

  // If the router state is missing (e.g. direct visit), send the user back
  // to the search page — the booking is anchored to the just-priced fare.
  useEffect(() => {
    if (!rec || !fare) {
      toast.error(
        "No flight in progress. Please pick a flight from search first.",
      );
      const t = setTimeout(() => navigate("/new-booking/flight"), 1500);
      return () => clearTimeout(t);
    }
  }, [rec, fare, navigate]);

  // Auto-redirect to the Flight Bookings list once a confirmation lands,
  // mirroring the hotel booking flow (HotelBookingPage → hotel-booking-list).
  // Short delay so the agent still sees the PNR + e-ticket numbers in the
  // success modal; the "View All Bookings" button remains for an immediate
  // jump, and "New Search" cancels the pending navigation.
  // It stays open when something still needs the agent's attention.
  useEffect(() => {
    if (!confirmation || confirmation.needsAttention) return;
    const t = setTimeout(
      () => navigate("/booking-details/flight-booking-list"),
      3500,
    );
    return () => clearTimeout(t);
  }, [confirmation, navigate]);

  // ── Trip Summary helpers (from rec / selectedFamily / fare) ──────────
  const summary = useMemo(() => {
    const legs = journeyLegs(rec);
    if (!legs.length) return null;
    const first = rec.legs.find((l) => l?.segments?.length).segments[0];
    const carrier = first.marketingCarrier || rec.validatingCarrier || "";
    return {
      legs,
      tripType: tripTypeOf(rec),
      departure: legs[0].departure,
      airline: first.airLineName || carrier,
      equipment: first.aircraft,
      cabinBaggage: isNewFare
        ? null
        : selectedFamily?.baggage?.cabin || fare?.baggageDetails?.cabinBaggage || null,
      checkinBaggage: isNewFare
        ? null
        : selectedFamily?.baggage?.checkin ||
          fare?.baggageDetails?.checkinBaggage ||
          checkedBaggageText(rec),
      refund: refundInfo(
        isNewFare ? null : selectedFamily?.refundStatus ? selectedFamily : rec?.pricing,
      ),
    };
  }, [rec, fare, selectedFamily, isNewFare]);

  const currency = chosenFamily?.currency || fare?.currency || "AED";
  const fareFamily = isNewFare ? null : selectedFamily?.familyCode || fare?.fareFamily || null;
  const netFare = selectedFamily?.netFare ?? fare?.totalFare ?? null;
  // Sell price of the fare the agent clicked, for everyone travelling. The
  // fare check already adds up the passengers, so it is not multiplied here.
  const total = Number(
    agreedTotal ??
      selectedFamily?.price ??
      fare?.totalRateWithMarkup ??
      fare?.totalFare ??
      0,
  );
  // What the agent's credit has to cover: the flight and the add-ons.
  const grandTotal = sumAmounts(total, extras.addOnTotal);

  // ── Agent balance (matches HotelBookingPage) ──
  // Effective available credit = regular available balance + any Temporary
  // Credit currently active. Same endpoint the hotel booking page uses so
  // the two flows agree on the agent's spending power.
  useEffect(() => {
    if (!agentId) {
      setAgentAvailableBalance(null);
      return;
    }
    let cancelled = false;
    axiosInstance
      .get(`/api/agent-credit-limit/agent/${agentId}`)
      .then((res) => {
        if (cancelled) return;
        const combined =
          res?.data?.effectiveAvailableCreditLimit ??
          res?.data?.availableCreditLimit ??
          null;
        setAgentAvailableBalance(combined);
        setBalanceUnknown(combined == null);
      })
      .catch(() => {
        // No credit-limit row, or it could not be read: the reply is the same
        // for both. The server checks the credit before it books anything.
        if (cancelled) return;
        setAgentAvailableBalance(null);
        setBalanceUnknown(true);
      });
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  // Sufficient credit = agent's available balance covers the whole booking.
  // Null while loading so the UI doesn't flash the wrong scenario.
  const hasSufficientCredit = useMemo(() => {
    if (agentAvailableBalance == null) return null;
    return Number(agentAvailableBalance) >= grandTotal;
  }, [agentAvailableBalance, grandTotal]);

  const creditTooLow = hasSufficientCredit === false;

  // ── Handlers ─────────────────────────────────────────────────────────
  const setField = (idx, key, value) => {
    setPassengers((prev) => {
      const next = prev.slice();
      next[idx] = { ...next[idx], [key]: value };
      return next;
    });
    // Clear the field's error the moment the user starts typing.
    setErrors((prev) => {
      const k = `${idx}.${key}`;
      if (!(k in prev)) return prev;
      const clone = { ...prev };
      delete clone[k];
      return clone;
    });
  };

  const setCustomerField = (key, value) => {
    setCustomer((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      const k = `customer.${key}`;
      if (!(k in prev)) return prev;
      const clone = { ...prev };
      delete clone[k];
      return clone;
    });
  };

  const validate = () => {
    const errs = {};
    passengers.forEach((p, i) => {
      const isAdult = p.type === "ADT";
      const isPrimary = i === 0;

      if (!p.salutation) errs[`${i}.salutation`] = "Required";
      if (!p.firstName?.trim()) errs[`${i}.firstName`] = "Required";
      if (!p.lastName?.trim()) errs[`${i}.lastName`] = "Required";
      if (!p.gender) errs[`${i}.gender`] = "Required";
      if (!p.dateOfBirth) {
        // DOB is truly Amadeus-mandatory for CHD/INF; recommended for ADT
        // so we can compute age for pricing sanity checks.
        errs[`${i}.dateOfBirth`] = "Required";
      }
      // Contact + email required on the primary passenger ONLY when the
      // customer section is set to "same as primary" — otherwise the
      // customer section carries them.
      if (isPrimary && customer.sameAsPrimary) {
        if (!p.contactNumber?.trim()) {
          errs[`${i}.contactNumber`] = "Contact required on primary passenger";
        }
        if (!p.email?.trim()) {
          errs[`${i}.email`] = "Email required on primary passenger";
        } else if (!/^\S+@\S+\.\S+$/.test(p.email.trim())) {
          errs[`${i}.email`] = "Enter a valid email";
        }
      }
      // Basic DOB sanity — infants under 2, children 2-11, adults 12+
      if (p.dateOfBirth) {
        const dob = new Date(p.dateOfBirth);
        const now = new Date();
        const ageYears = (now - dob) / (365.25 * 24 * 3600 * 1000);
        if (Number.isFinite(ageYears)) {
          if (p.type === "INF" && ageYears >= 2) {
            errs[`${i}.dateOfBirth`] = "Infant must be under 2 years";
          } else if (p.type === "CHD" && (ageYears < 2 || ageYears >= 12)) {
            errs[`${i}.dateOfBirth`] = "Child must be 2–11 years";
          } else if (isAdult && ageYears < 12) {
            errs[`${i}.dateOfBirth`] = "Adult must be 12+ years";
          }
        }
      }
      const docErrors = travelDocErrors(p, { required: needsPassport, tripEnd });
      Object.entries(docErrors).forEach(([key, message]) => {
        errs[`${i}.${key}`] = message;
      });
    });
    repeatedPassports(passengers).forEach((i) => {
      errs[`${i}.passportNumber`] = "Already entered for another passenger";
    });

    // Customer section — only validate when NOT using primary passenger.
    if (!customer.sameAsPrimary) {
      if (!customer.firstName?.trim()) {
        errs["customer.firstName"] = "Customer first name is required";
      }
      if (!customer.lastName?.trim()) {
        errs["customer.lastName"] = "Customer last name is required";
      }
      if (!customer.email?.trim()) {
        errs["customer.email"] = "Customer email is required";
      } else if (!/^\S+@\S+\.\S+$/.test(customer.email.trim())) {
        errs["customer.email"] = "Enter a valid email";
      }
      if (!customer.contactNumber?.trim()) {
        errs["customer.contactNumber"] = "Customer contact number is required";
      }
    }

    return errs;
  };

  const buildPayload = (acceptedTotal) => {
    // The backend re-computes segments from rec.legs; we mirror the same
    // shape FlightBestPriceCheck used to build the pricing request, plus
    // the extra display/persistence fields (fromCity/toCity/arrival/cabin/
    // fareBasis) that the backend writes verbatim onto flight_booking_segment.
    const legs = (rec?.legs || []).map((leg) => ({
      origin: leg.from || leg.segments?.[0]?.departureAirportCode,
      destination:
        leg.to ||
        leg.segments?.[leg.segments.length - 1]?.arrivalAirportCode,
      segments: (leg.segments || []).map((s) => {
        // bookingClass fallback — same convention as the pricing call.
        const bookingClassFallback =
          s.bookingClass ||
          (s.fareBasis && s.fareBasis.length > 0 ? s.fareBasis.charAt(0) : "Y");
        return {
          from: s.departureAirportCode || s.from,
          to: s.arrivalAirportCode || s.to,
          fromCity: s.departureCityName || null,
          toCity: s.arrivalCityName || null,
          departureDateTime: s.departureDateTime,
          arrivalDateTime: s.arrivalDateTime || null,
          marketingCarrier: s.marketingCarrier,
          operatingCarrier: s.operatingCarrier || s.marketingCarrier,
          flightNumber: s.flightNumber,
          bookingClass: bookingClassFallback,
          cabin: s.cabin || null,
          fareBasis: s.fareBasis || null,
        };
      }),
    }));

    const primary = passengers[0];
    // Contact + receivedFrom come from the customer section when the
    // booker is a separate entity; otherwise fall back to the primary
    // passenger's own details. Whichever source we use is what Amadeus
    // stores on the AP + RF elements of the PNR.
    const useCustomer = !customer.sameAsPrimary;
    const contactEmail = useCustomer
      ? customer.email?.trim()
      : primary?.email?.trim();
    const contactPhone = useCustomer
      ? customer.contactNumber?.trim()
      : primary?.contactNumber?.trim();
    const receivedFromRaw = useCustomer
      ? [customer.firstName, customer.lastName].filter(Boolean).join(" ")
      : [primary?.firstName, primary?.lastName].filter(Boolean).join(" ");

    // What the agent agreed to. The server compares it with Amadeus's live
    // price and issues nothing when the two differ. It also saves the terms,
    // so after a price change those of the earlier fare are left out.
    const keepTerms = !isNewFare && acceptedTotal === total;
    const fareSnapshot = fare
      ? {
          fareFamily: keepTerms ? fareFamily : null,
          currency,
          baseFare: keepTerms ? selectedFamily?.baseFare ?? fare.baseFare ?? null : null,
          taxAmount: keepTerms ? selectedFamily?.taxAmount ?? fare.totalTax ?? null : null,
          totalFare: acceptedTotal,
          refundable: keepTerms ? selectedFamily?.refundable ?? null : null,
          fareBasis: keepTerms ? selectedFamily?.fareBasis || null : null,
        }
      : null;

    const paymentInfo = {
      mode: payment.mode,
      transactionReference: payment.transactionReference?.trim() || null,
    };

    return {
      agentId: agentId || null,
      tripType: tripTypeOf(rec),
      adult: adultCount,
      children: childrenCount,
      infant: infantCount,
      legs,
      passengers: passengers.map((p) => ({
        title: salutationToTitle(p.salutation),
        firstName: p.firstName?.trim(),
        middleName: p.middleName?.trim() || null,
        lastName: p.lastName?.trim(),
        type: p.type,
        dateOfBirth: p.dateOfBirth || null,
        gender: p.gender || null,
        address: p.address?.trim() || null,
        contactNumber: p.contactNumber?.trim() || null,
        email: p.email?.trim() || null,
        ...travelDocPayload(p),
      })),
      contactEmail: contactEmail || null,
      contactPhone: contactPhone || null,
      receivedFrom: receivedFromRaw.trim().toUpperCase() || "PASSENGER",
      customerCompany: (useCustomer && customer.company.trim()) || null,
      customerTaxId: (useCustomer && customer.taxId.trim()) || null,
      customerAddress: (useCustomer && customer.address.trim()) || null,
      fareSnapshot,
      paymentInfo,
      ...extras.payload(),
    };
  };

  const onConfirm = async (e) => {
    e?.preventDefault();
    setServerError(null);
    const pageErrors = validate();
    setErrors(pageErrors);
    const errs = { ...pageErrors, ...extras.validate() };
    if (Object.keys(errs).length > 0) {
      toast.error("Please fill in the highlighted fields.");
      // Scroll to the first invalid field for accessibility.
      const firstKey = Object.keys(errs)[0];
      const el = document.querySelector(`[data-field='${firstKey}']`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    await submitBooking(total);
  };

  const acceptNewPrice = () => {
    const newTotal = priceOffer.total;
    setPriceOffer(null);
    setAgreedTotal(newTotal);
    submitBooking(newTotal);
  };

  const submitBooking = async (acceptedTotal) => {
    setServerError(null);
    setSubmitting(true);
    try {
      const payload = buildPayload(acceptedTotal);
      // Override AxiosInstance's global 30s timeout — bookFlight chains 6
      // sequential Amadeus SOAP calls server-side (Sell, PNR Add, Price
      // PNR, Create TST, Issue Ticket, End Transact) behind one HTTP
      // request, so it needs the longest ceiling of any Amadeus call here.
      const res = await axiosInstance.post(
        "/api/amadeus/bookFlight",
        payload,
        { timeout: 120000 },
      );
      const data = res?.data || {};
      if (data.success && data.pnrRecordLocator) {
        setConfirmation({
          pnr: data.pnrRecordLocator,
          bookingId: data.bookingId || null,
          persistenceStatus: data.persistenceStatus || null,
          ticketNumbers: data.ticketNumbers || [],
          warnings: data.warnings || [],
          deducted:
            data.paymentStatus === "PAID"
              ? Number(data.currentTotal ?? sumAmounts(acceptedTotal, extras.addOnTotal))
              : null,
          airlineRequests: (data.extras || []).filter((x) => x.kind !== "ADD_ON").length,
          needsAttention:
            (extras.wanted && !data.extras) ||
            data.paymentStatus === "PENDING" ||
            data.persistenceStatus === "PENDING_SAVE" ||
            data.passportsConfirmed === false,
        });
      } else if (data.availableCredit != null) {
        // Refused before anything was sent to the airline.
        const available = Number(data.availableCredit);
        setAgentAvailableBalance(available);
        setBalanceUnknown(false);
        setCreditShortfall({ needed: sumAmounts(acceptedTotal, extras.addOnTotal), available });
      } else if (data.priceChanged && data.currentTotal != null) {
        // Nothing was booked. Book again only if the agent takes the new price.
        setPriceOffer({ total: Number(data.currentTotal), currency: data.currency || currency });
      } else {
        // Business failure — server returned 200 with success=false.
        setServerError(
          data.errorMessage ||
            "Booking failed. Please try again or pick another fare.",
        );
        toast.error("Booking failed");
        // It may have been an add-on whose price changed: show today's prices.
        extras.reload();
      }
    } catch (err) {
      // Our server explains a refusal in `message`. A 5xx without one, or no
      // reply at all, is a timeout on the way: the booking may still have gone
      // through, so a blind retry could book the trip twice.
      const reply = err?.response;
      const refusal =
        reply?.data?.message ||
        (reply?.status < 500 ? reply.data?.error || "Booking failed. Please try again." : null);
      setServerError(
        refusal ||
          "No answer came back, so the booking may have gone through. Check the Flight Booking list before you try again.",
      );
      toast.error(refusal ? "Booking failed" : "Booking not confirmed");
    } finally {
      setSubmitting(false);
    }
  };

  // ── Quotation PDF ────────────────────────────────────────────────────
  // Quotes what the Flight Summary and Price Details cards show: the route,
  // every segment of the selected recommendation, passengers, baggage and
  // the sell-price Total (the net fare is never put on the quotation).
  const buildFlightQuotationPayload = () => {
    if (!rec || !fare) return null;
    const legs = Array.isArray(rec.legs) ? rec.legs : [];
    const trip = summary?.legs || [];
    const tripType = TRIP_LABELS[summary?.tripType] || "";
    const paxSummary = `${adultCount} Adult${adultCount !== 1 ? "s" : ""}${
      childrenCount
        ? `, ${childrenCount} Child${childrenCount !== 1 ? "ren" : ""}`
        : ""
    }${infantCount ? `, ${infantCount} Infant${infantCount !== 1 ? "s" : ""}` : ""}`;

    // Prepared For: the separate booker when "Same as Primary" is unticked,
    // otherwise the primary passenger — only once a name has been typed.
    const primary = passengers[0] || {};
    const useCustomer = !customer.sameAsPrimary;
    const names = (
      useCustomer
        ? [customer.firstName, customer.lastName]
        : [primary.firstName, primary.middleName, primary.lastName]
    )
      .map((p) => (p ? String(p).trim() : ""))
      .filter(Boolean);
    const customerName = names.length
      ? [useCustomer ? "" : primary.salutation || "", ...names]
          .filter(Boolean)
          .join(" ")
      : "";

    const segments = legs.flatMap((leg) =>
      Array.isArray(leg?.segments) ? leg.segments : [],
    );
    const dateChange = isNewFare
      ? null
      : selectedFamily?.flexibility?.dateChange || fare.flexibility?.dateChange;
    const cancellationPolicy = [
      summary ? `Cancellation: ${summary.refund.label}. ${summary.refund.note}` : "",
      typeof dateChange === "string" && dateChange ? `Date change: ${dateChange}` : "",
    ].filter(Boolean);

    return {
      bookingType: "FLIGHT",
      agentId: Number(agentId) || null,
      currency,
      serviceName:
        trip.map((l) => `${l.fromCode} to ${l.toCode}`).join(", ") || "Flight",
      serviceSubtitle: [summary?.airline, tripType].filter(Boolean).join(", "),
      customerName: customerName || null,
      customerEmail: customerName
        ? ((useCustomer ? customer.email : primary.email) || "").trim() || null
        : null,
      customerMobile: customerName
        ? ((useCustomer ? customer.contactNumber : primary.contactNumber) || "").trim() ||
          null
        : null,
      details: [
        { label: "Trip", value: tripType },
        { label: "Airline", value: summary?.airline || "" },
        {
          label: "Departure",
          value: summary
            ? `${fmtWeekdayDate(summary.departure)}, ${fmtTime(summary.departure)}`
            : "",
        },
        { label: "Passengers", value: paxSummary },
        { label: "Cabin Baggage", value: summary?.cabinBaggage || "As per airline" },
        { label: "Check-In Baggage", value: summary?.checkinBaggage || "As per airline" },
        { label: "Fare Family", value: fareFamily || "" },
        { label: "Fare Type", value: summary?.refund.label || "" },
      ],
      priceItems: [
        {
          description: "Airfare",
          details: `${paxSummary}${fareFamily ? `, ${fareFamily} fare` : ""}`,
          amount: total,
        },
        ...extras.addOnLines.map((l) => ({
          description: l.name,
          details: `${l.quantity} × ${currency} ${fmtAmount(l.unitPrice)}`,
          amount: l.amount,
        })),
      ],
      totalAmount: grandTotal,
      itineraryTitle: "Flight Itinerary",
      itineraryDayLabel: "#",
      itinerary: segments.map((seg, i) => ({
        day: i + 1,
        heading: `${seg.airLineName ? `${seg.airLineName} ` : ""}${
          seg.marketingCarrier || ""
        }${seg.flightNumber || ""}`.trim(),
        place: `${seg.departureAirportCode || seg.from || ""} to ${
          seg.arrivalAirportCode || seg.to || ""
        }`,
        activities: [
          `Departs ${fmtWeekdayDate(seg.departureDateTime)}, ${fmtTime(seg.departureDateTime)}${
            seg.departureTerminal ? ` (Terminal ${seg.departureTerminal})` : ""
          }`,
          `Arrives ${fmtWeekdayDate(seg.arrivalDateTime)}, ${fmtTime(seg.arrivalDateTime)}${
            seg.arrivalTerminal ? ` (Terminal ${seg.arrivalTerminal})` : ""
          }`,
          seg.cabin ? `Cabin: ${seg.cabin}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      })),
      cancellationPolicy,
      notes:
        typeof fare.lastTicketingDate === "string" && fare.lastTicketingDate
          ? [`Last ticketing date: ${fare.lastTicketingDate}`]
          : [],
    };
  };

  // ── Render ───────────────────────────────────────────────────────────
  return (
    <div>
      <TopBar />
      <div style={{ display: "flex", minHeight: "calc(100vh - 60px)" }}>
        <Sidebar />
        <main style={{ flex: 1, padding: "24px", background: "#f7f8fa" }}>
          <div className="d-flex align-items-center gap-3 mb-3">
            <Button
              variant="outline-secondary"
              size="sm"
              onClick={() => navigate(-1)}
              disabled={submitting}
            >
              <FaArrowLeft style={{ marginRight: 6 }} />
              Back
            </Button>
            <h4 style={{ margin: 0 }}>
              <FaShoppingCart style={{ marginRight: 8, color: "#e11d48" }} />
              Flight Booking
            </h4>
          </div>

          <Form onSubmit={onConfirm}>
            <Row className="g-4">
              {/* ── Left column: Passenger Details ──
                  Trip Summary lives only in the right-side "Flight Summary"
                  card now (see below) — no need to show the same itinerary
                  twice on this page. */}
              <Col lg={8}>
                {/* Passenger Details */}
                <Card className="shadow-sm" style={{ borderRadius: 12 }}>
                  <Card.Body>
                    <div className="d-flex align-items-center mb-3">
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 8,
                          background: "#e11d48",
                          color: "#fff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          marginRight: 10,
                        }}
                      >
                        <FaUsers />
                      </div>
                      <h5 className="mb-0">Passenger Details</h5>
                    </div>

                    {serverError && (
                      <Alert
                        variant="danger"
                        className="mb-3"
                        onClose={() => setServerError(null)}
                        dismissible
                      >
                        <strong>Booking failed.</strong> {serverError}
                      </Alert>
                    )}

                    {/* One PassengerCard per traveller — ADT counted first, then CHD, then INF */}
                    {passengers.map((p, idx) => (
                      <PassengerCard
                        key={idx}
                        idx={idx}
                        p={p}
                        errors={errors}
                        setField={setField}
                        ordinal={
                          // Ordinal within its own type — Adult 1..N, Child 1..N, Infant 1..N
                          passengers
                            .slice(0, idx + 1)
                            .filter((q) => q.type === p.type).length
                        }
                        isPrimary={idx === 0}
                        needsPassport={needsPassport}
                        tripEnd={tripEnd}
                        countries={countries}
                      />
                    ))}
                  </Card.Body>
                </Card>

                <div className="mt-4">
                  <FlightExtrasCard
                    extras={extras}
                    passengers={passengers.map((p, idx) => ({
                      type: p.type,
                      label:
                        [p.firstName, p.lastName].join(" ").trim() ||
                        paxLabel(
                          p.type,
                          passengers.slice(0, idx + 1).filter((q) => q.type === p.type).length,
                        ),
                    }))}
                    currency={currency}
                    formatAmount={fmtAmount}
                    disabled={submitting}
                  />
                </div>

                {/* Customer Details — sits BELOW Passenger Details per
                    user preference. When "Same as Primary Passenger" is
                    ticked (the default), the fields collapse and the
                    booking uses the primary passenger's email + phone +
                    name for the AP + RF elements on the PNR. Untick to
                    capture a separate booker identity. */}
                <div className="mt-4">
                  <CustomerDetailsCard
                    customer={customer}
                    setCustomerField={setCustomerField}
                    errors={errors}
                  />
                </div>

                {/* Payment, after Customer Details so the agent reviews the
                    traveller info first. */}
                <div className="mt-4">
                  <PaymentSection
                    payment={payment}
                    setPaymentField={setPaymentField}
                    agentAvailableBalance={agentAvailableBalance}
                    currency={currency}
                  />
                </div>
              </Col>

              {/* ── Right column: Flight Summary + Price Details (sticky) ──
                  Mirrors HotelBookingPage's right sidebar layout exactly:
                  a "Booking Summary"-style card with a colored header bar
                  and icon+label detail rows, a separate "Price Details"
                  card with the total, then a sticky action bar — reusing
                  HotelBookingPage.css's .hbp-* classes so both booking
                  flows look like one product. */}
              <Col lg={4}>
                <div className="hbp-sticky-summary">
                  <Card className="shadow-sm rounded-3 mb-3 booking-summary-card border-0 overflow-hidden">
                    <Card.Header className="bg-primary text-white py-2 rounded-top">
                      <h6 className="mb-0 d-flex align-items-center">
                        <FaPlaneDeparture className="me-2" /> Flight Summary
                      </h6>
                    </Card.Header>
                    <Card.Body className="p-3">
                      {summary && (
                        <div className="mb-3">
                          <div className="fw-bold text-primary mb-1">
                            {TRIP_LABELS[summary.tripType]}
                            {summary.airline ? `, ${summary.airline}` : ""}
                          </div>
                          {summary.equipment && (
                            <div className="text-muted small mb-2">{summary.equipment}</div>
                          )}
                          <Badge
                            bg={summary.refund.variant}
                            text={refundBadgeText(summary.refund)}
                            title={summary.refund.note}
                          >
                            {summary.refund.label}
                          </Badge>
                        </div>
                      )}

                      {/* One block per direction: a return is two trips, each
                          with its own times, stops and duration. */}
                      {(summary?.legs || []).map((leg, i) => (
                        <div key={i} className="border-top pt-2 mb-2">
                          <div className="fw-semibold mb-1">
                            {leg.fromCity ? `${leg.fromCity} ` : ""}({leg.fromCode}) →{" "}
                            {leg.toCity ? `${leg.toCity} ` : ""}({leg.toCode})
                          </div>
                          <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                            <span className="badge bg-light text-dark border">{leg.flights}</span>
                            <span className="badge bg-light text-dark border">{leg.stopsLabel}</span>
                            {leg.duration && (
                              <span className="badge bg-light text-dark border">{leg.duration}</span>
                            )}
                          </div>
                          {[
                            ["Departure", leg.departure, leg.fromCode, leg.fromTerminal],
                            ["Arrival", leg.arrival, leg.toCode, leg.toTerminal],
                          ].map(([label, when, code, terminal]) => (
                            <div className="hbp-summary-row align-items-start" key={label}>
                              <div className="hbp-summary-label">
                                <FaCalendarAlt className="me-2 text-primary" />
                                {label}
                              </div>
                              <div className="hbp-summary-value text-end">
                                {`${fmtWeekdayDate(when)}, ${fmtTime(when)}`}
                                {terminal && (
                                  <div className="text-muted small fw-normal">
                                    {code}, Terminal {terminal}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      ))}
                      <div className="hbp-summary-row align-items-start">
                        <div className="hbp-summary-label">
                          <FaUsers className="me-2 text-primary" />
                          Passengers
                        </div>
                        <div className="hbp-summary-value text-end">
                          {adultCount} Adult{adultCount !== 1 ? "s" : ""}
                          {childrenCount
                            ? `, ${childrenCount} Child${childrenCount !== 1 ? "ren" : ""}`
                            : ""}
                          {infantCount
                            ? `, ${infantCount} Infant${infantCount !== 1 ? "s" : ""}`
                            : ""}
                        </div>
                      </div>
                      <div className="hbp-summary-row">
                        <div className="hbp-summary-label">
                          <FaSuitcase className="me-2 text-primary" />
                          Cabin Baggage
                        </div>
                        <div className="hbp-summary-value text-end" style={{ fontSize: 12 }}>
                          {summary?.cabinBaggage || "As per airline"}
                        </div>
                      </div>
                      <div className="hbp-summary-row">
                        <div className="hbp-summary-label">
                          <FaSuitcase className="me-2 text-primary" />
                          Check-In Baggage
                        </div>
                        <div className="hbp-summary-value text-end" style={{ fontSize: 12 }}>
                          {summary?.checkinBaggage || "As per airline"}
                        </div>
                      </div>
                    </Card.Body>
                  </Card>

                  <Card className="shadow-sm rounded-3 border-0 hbp-price-card">
                    <Card.Header className="bg-light py-2">
                      <h6 className="mb-0 fw-bold">Price Details</h6>
                    </Card.Header>
                    <Card.Body className="p-3">
                      {netFare != null && agreedTotal == null && (
                        <div className="hbp-summary-row">
                          <div className="hbp-summary-label">Net Fare</div>
                          <div className="hbp-summary-value">
                            {currency} {fmtAmount(netFare)}
                          </div>
                        </div>
                      )}
                      {fareFamily && (
                        <div className="hbp-summary-row">
                          <div className="hbp-summary-label">Fare Family</div>
                          <div className="hbp-summary-value">{fareFamily}</div>
                        </div>
                      )}
                      {extras.addOnLines.length > 0 && (
                        <>
                          <div className="hbp-summary-row">
                            <div className="hbp-summary-label">Flight</div>
                            <div className="hbp-summary-value">
                              {currency} {fmtAmount(total)}
                            </div>
                          </div>
                          {extras.addOnLines.map((l) => (
                            <div className="hbp-summary-row" key={l.addonId}>
                              <div className="hbp-summary-label">
                                {l.name}
                                {l.quantity > 1 && ` × ${l.quantity}`}
                              </div>
                              <div className="hbp-summary-value">
                                {currency} {fmtAmount(l.amount)}
                              </div>
                            </div>
                          ))}
                        </>
                      )}
                      <hr className="my-2" />
                      <div className="hbp-summary-row fw-bold">
                        <div className="hbp-summary-label text-danger">Total</div>
                        <div className="hbp-summary-value text-danger" style={{ fontSize: 20 }}>
                          {currency} {fmtAmount(grandTotal)}
                        </div>
                      </div>
                    </Card.Body>
                  </Card>

                  {/* Quotation — under the Price Details it quotes, above the
                      Confirm Booking bar (a type="button", so it never
                      submits this form). */}
                  <QuotationPdfCard
                    buildPayload={buildFlightQuotationPayload}
                    disabled={!rec || !fare || submitting}
                  />

                  {/* Confirm stays active: the server checks the credit again,
                      so a top-up made meanwhile counts without a reload. */}
                  {(creditTooLow || balanceUnknown) && (
                    <Alert variant="warning" className="mt-3 mb-0 small">
                      {creditTooLow ? (
                        <>
                          <strong>Insufficient credit balance.</strong> This booking needs {currency}{" "}
                          {fmtAmount(grandTotal)}, but the agent has {currency}{" "}
                          {fmtAmount(agentAvailableBalance)}. Add credit before you confirm.
                        </>
                      ) : (
                        <>
                          <strong>This agent has no credit balance, or it could not be read.</strong>{" "}
                          The booking will not go through unless their credit covers it.
                        </>
                      )}
                    </Alert>
                  )}

                  <div className="hbp-action-bar mt-3">
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="w-100"
                      style={{
                        background: "#e11d48",
                        border: "none",
                        color: "#fff",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        padding: "12px",
                        fontSize: 15,
                        boxShadow: "0 4px 12px rgba(225, 29, 72, 0.35)",
                      }}
                    >
                      {submitting ? (
                        <>
                          <Spinner size="sm" animation="border" className="me-2" />
                          Booking…
                        </>
                      ) : (
                        "Confirm Booking"
                      )}
                    </Button>

                    <div
                      className="text-muted text-center mt-2"
                      style={{ fontSize: 11 }}
                    >
                      <FaInfoCircle className="me-1" />
                      By confirming you agree to the fare rules of the selected fare.
                    </div>
                  </div>
                </div>
              </Col>
            </Row>
          </Form>
        </main>
      </div>

      {/* The live price differs from the accepted one; nothing is booked yet. */}
      <Modal show={!!priceOffer} onHide={() => setPriceOffer(null)} centered backdrop="static">
        <Modal.Header closeButton>
          <Modal.Title>The price has changed</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="hbp-summary-row">
            <div className="hbp-summary-label">Flight price you accepted</div>
            <div className="hbp-summary-value">
              {currency} {fmtAmount(total)}
            </div>
          </div>
          <div className="hbp-summary-row fw-bold">
            <div className="hbp-summary-label">Flight price now</div>
            <div className="hbp-summary-value">
              {priceOffer?.currency} {fmtAmount(priceOffer?.total)}
            </div>
          </div>
          {extras.addOnTotal > 0 && (
            <>
              <div className="hbp-summary-row">
                <div className="hbp-summary-label">Add-ons</div>
                <div className="hbp-summary-value">
                  {currency} {fmtAmount(extras.addOnTotal)}
                </div>
              </div>
              <div className="hbp-summary-row fw-bold">
                <div className="hbp-summary-label">Total now</div>
                <div className="hbp-summary-value">
                  {currency} {fmtAmount(sumAmounts(priceOffer?.total, extras.addOnTotal))}
                </div>
              </div>
            </>
          )}
          <p className="text-muted small mt-3 mb-0">
            Nothing has been booked. The new price can come with different refund, change and
            baggage terms. To see them, go back to the search and check the fare again.
          </p>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => setPriceOffer(null)}>
            Do not book
          </Button>
          <Button variant="primary" onClick={acceptNewPrice}>
            Book at {priceOffer?.currency}{" "}
            {fmtAmount(sumAmounts(priceOffer?.total, extras.addOnTotal))}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Too little credit; the server refused before contacting the airline. */}
      <Modal show={!!creditShortfall} onHide={() => setCreditShortfall(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title>
            <FaExclamationTriangle className="me-2 text-warning" />
            Insufficient credit balance
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="hbp-summary-row fw-bold">
            <div className="hbp-summary-label">This booking</div>
            <div className="hbp-summary-value">
              {currency} {fmtAmount(creditShortfall?.needed)}
            </div>
          </div>
          <div className="hbp-summary-row">
            <div className="hbp-summary-label">Agent's available balance</div>
            <div className="hbp-summary-value">
              {currency} {fmtAmount(creditShortfall?.available)}
            </div>
          </div>
          <p className="text-muted small mt-3 mb-0">
            The flight was not booked and nothing was deducted. Add credit to this agent, then press
            Confirm Booking again. The passenger details stay filled in.
          </p>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="primary" onClick={() => setCreditShortfall(null)}>
            OK
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Success modal — shows the PNR record locator */}
      <Modal
        show={!!confirmation}
        onHide={() => {}}
        centered
        backdrop="static"
      >
        <Modal.Header
          style={{
            background: "linear-gradient(135deg, #16a34a 0%, #15803d 100%)",
            color: "#fff",
          }}
        >
          <Modal.Title>
            <FaCheckCircle className="me-2" />
            Booking Confirmed
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="mb-2">Your flight has been booked successfully.</p>
          <div
            style={{
              background: "#f0fdf4",
              border: "1px solid #bbf7d0",
              borderRadius: 8,
              padding: 16,
              textAlign: "center",
              margin: "16px 0",
            }}
          >
            <div className="text-muted" style={{ fontSize: 12 }}>
              PNR RECORD LOCATOR
            </div>
            <div
              style={{
                fontSize: 30,
                fontWeight: 700,
                color: "#15803d",
                letterSpacing: 2,
                marginTop: 4,
              }}
            >
              {confirmation?.pnr}
            </div>
          </div>
          <div className="text-muted small">
            Please note your PNR number — you'll need it to view, modify, or
            cancel this booking.
          </div>
          {confirmation?.bookingId && (
            <div
              className="text-muted small mt-2"
              style={{ textAlign: "center" }}
            >
              Booking reference:{" "}
              <strong style={{ color: "#111" }}>
                #{confirmation.bookingId}
              </strong>
            </div>
          )}
          {confirmation?.deducted != null && (
            <div className="text-muted small mt-2" style={{ textAlign: "center" }}>
              Deducted from the agent's credit:{" "}
              <strong className="text-dark">
                {currency} {fmtAmount(confirmation.deducted)}
              </strong>
            </div>
          )}
          {confirmation?.airlineRequests > 0 && (
            <div className="text-muted small mt-2" style={{ textAlign: "center" }}>
              Your seat, meal and assistance requests are on their way to the airline. Its answer
              will be in the booking&apos;s details.
            </div>
          )}
          {confirmation?.ticketNumbers?.length > 0 && (
            <div
              className="mt-3"
              style={{
                background: "#eff6ff",
                border: "1px solid #bfdbfe",
                borderRadius: 8,
                padding: 12,
              }}
            >
              <div
                className="text-muted"
                style={{ fontSize: 11, marginBottom: 6 }}
              >
                E-TICKET NUMBER{confirmation.ticketNumbers.length > 1 ? "S" : ""}
              </div>
              {confirmation.ticketNumbers.map((tn, i) => (
                <div
                  key={i}
                  style={{
                    fontFamily: "monospace",
                    fontSize: 14,
                    fontWeight: 600,
                    color: "#1e40af",
                  }}
                >
                  {tn}
                </div>
              ))}
            </div>
          )}
          {confirmation?.persistenceStatus === "PENDING_SAVE" && (
            <Alert
              variant="warning"
              className="mt-3 mb-0"
              style={{ fontSize: 12 }}
            >
              <strong>Heads up:</strong> Your booking is confirmed with the
              airline but the local record needs manual reconciliation. Our
              team has been notified.
            </Alert>
          )}
          {confirmation?.warnings?.length > 0 && (
            <Alert variant="warning" className="mt-3 mb-0" style={{ fontSize: 12 }}>
              <strong>Please note:</strong>
              <ul className="mb-0 mt-1" style={{ paddingLeft: 18 }}>
                {confirmation.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </Alert>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="outline-secondary"
            onClick={() => navigate("/new-booking/flight")}
          >
            New Search
          </Button>
          <Button
            variant="primary"
            onClick={() => navigate("/booking-details/flight-booking-list")}
          >
            View All Bookings
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

/* ── CustomerDetailsCard — booker's info (may differ from passengers) ─ */
const CustomerDetailsCard = ({ customer, setCustomerField, errors }) => {
  const err = (key) => errors[`customer.${key}`];
  const disabled = customer.sameAsPrimary;

  return (
    <Card
      className="mb-4 shadow-sm"
      style={{ borderRadius: 12 }}
    >
      <Card.Body>
        <div className="d-flex align-items-center justify-content-between flex-wrap mb-3">
          <div className="d-flex align-items-center">
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                background: "#e11d48",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginRight: 10,
              }}
            >
              <FaUserTie />
            </div>
            <h5 className="mb-0">Customer Details</h5>
          </div>
          <Form.Check
            type="checkbox"
            id="customer-same-as-primary"
            label="Same as Primary Passenger"
            checked={customer.sameAsPrimary}
            onChange={(e) =>
              setCustomerField("sameAsPrimary", e.target.checked)
            }
            className="fw-semibold"
          />
        </div>

        <div
          className="text-muted mb-3"
          style={{ fontSize: 12, lineHeight: 1.5 }}
        >
          <FaInfoCircle className="me-1" />
          Customer is the person <strong>making the booking</strong>. Their
          email and contact number are used for booking confirmation and any
          follow-up communication — the passenger's own details go on the
          ticket. Tick the box above when the booker is the primary
          passenger travelling.
        </div>

        {!disabled && (
          <>
            <Row className="g-3 mb-2">
              <Col md={6}>
                <Form.Label className="small fw-semibold">
                  First Name <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  data-field="customer.firstName"
                  type="text"
                  placeholder="Customer first name"
                  value={customer.firstName}
                  onChange={(e) =>
                    setCustomerField("firstName", e.target.value)
                  }
                  isInvalid={!!err("firstName")}
                />
                <Form.Control.Feedback type="invalid">
                  {err("firstName")}
                </Form.Control.Feedback>
              </Col>
              <Col md={6}>
                <Form.Label className="small fw-semibold">
                  Last Name <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  data-field="customer.lastName"
                  type="text"
                  placeholder="Customer last name"
                  value={customer.lastName}
                  onChange={(e) =>
                    setCustomerField("lastName", e.target.value)
                  }
                  isInvalid={!!err("lastName")}
                />
                <Form.Control.Feedback type="invalid">
                  {err("lastName")}
                </Form.Control.Feedback>
              </Col>
            </Row>

            <Row className="g-3 mb-2">
              <Col md={6}>
                <Form.Label className="small fw-semibold">
                  Email <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  data-field="customer.email"
                  type="email"
                  placeholder="Customer email address"
                  value={customer.email}
                  onChange={(e) => setCustomerField("email", e.target.value)}
                  isInvalid={!!err("email")}
                />
                <Form.Control.Feedback type="invalid">
                  {err("email")}
                </Form.Control.Feedback>
              </Col>
              <Col md={6}>
                <Form.Label className="small fw-semibold">
                  Contact Number <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  data-field="customer.contactNumber"
                  type="tel"
                  placeholder="Customer contact number"
                  value={customer.contactNumber}
                  onChange={(e) =>
                    setCustomerField("contactNumber", e.target.value)
                  }
                  isInvalid={!!err("contactNumber")}
                />
                <Form.Control.Feedback type="invalid">
                  {err("contactNumber")}
                </Form.Control.Feedback>
              </Col>
            </Row>

            <Row className="g-3 mb-2">
              <Col md={12}>
                <Form.Label className="small fw-semibold">Address</Form.Label>
                <Form.Control
                  as="textarea"
                  rows={1}
                  maxLength={500}
                  placeholder="Customer full address (optional)"
                  value={customer.address}
                  onChange={(e) =>
                    setCustomerField("address", e.target.value)
                  }
                />
              </Col>
            </Row>

            <Row className="g-3">
              <Col md={6}>
                <Form.Label className="small fw-semibold">
                  Company{" "}
                  <span className="text-muted small">(optional)</span>
                </Form.Label>
                <Form.Control
                  type="text"
                  maxLength={150}
                  placeholder="Company / organisation name"
                  value={customer.company}
                  onChange={(e) =>
                    setCustomerField("company", e.target.value)
                  }
                />
              </Col>
              <Col md={6}>
                <Form.Label className="small fw-semibold">
                  Tax ID / GSTIN{" "}
                  <span className="text-muted small">(optional)</span>
                </Form.Label>
                <Form.Control
                  type="text"
                  maxLength={50}
                  placeholder="For invoice — GSTIN, VAT, etc."
                  value={customer.taxId}
                  onChange={(e) =>
                    setCustomerField("taxId", e.target.value)
                  }
                />
              </Col>
            </Row>
          </>
        )}
      </Card.Body>
    </Card>
  );
};

/* ── PassengerCard — one card per traveller ─────────────────────────── */
const PassengerCard = ({
  idx,
  p,
  errors,
  setField,
  ordinal,
  isPrimary,
  needsPassport,
  tripEnd,
  countries,
}) => {
  const isAdult = p.type === "ADT";
  const showContact = isPrimary; // primary guest carries booking contact
  const err = (key) => errors[`${idx}.${key}`];

  const typeBadge = p.type === "CHD" ? "CHD" : p.type === "INF" ? "INF" : "ADT";
  const badgeBg = p.type === "CHD" ? "info" : p.type === "INF" ? "warning" : "primary";

  return (
    <Card
      className="mb-3"
      style={{
        border: `1px solid ${isPrimary ? "#fecdd3" : "#e5e7eb"}`,
        borderLeftWidth: 4,
        borderLeftColor: isPrimary ? "#e11d48" : "#fecdd3",
        borderRadius: 10,
      }}
    >
      <Card.Body>
        <div className="d-flex justify-content-between align-items-center flex-wrap mb-3">
          <h6 className="mb-0" style={{ fontSize: 16, fontWeight: 600 }}>
            <FaUsers className="me-2" style={{ color: "#e11d48" }} />
            {paxLabel(p.type, ordinal)}
            <Badge bg={badgeBg} className="ms-2" style={{ fontSize: 10 }}>
              {typeBadge}
            </Badge>
          </h6>
          {isPrimary && (
            <Badge
              style={{
                background: "#e11d48",
                fontSize: 10,
                padding: "6px 10px",
                letterSpacing: 0.5,
              }}
            >
              PRIMARY GUEST
            </Badge>
          )}
        </div>

        {/* Row 1 — Salutation / First / Middle / Last */}
        <Row className="g-3 mb-2">
          <Col md={3}>
            <Form.Label className="small fw-semibold">
              Salutation <span className="text-danger">*</span>
            </Form.Label>
            <Form.Select
              data-field={`${idx}.salutation`}
              value={p.salutation}
              onChange={(e) => setField(idx, "salutation", e.target.value)}
              isInvalid={!!err("salutation")}
            >
              <option value="">Select</option>
              {SALUTATIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Form.Select>
            <Form.Control.Feedback type="invalid">
              {err("salutation")}
            </Form.Control.Feedback>
          </Col>
          <Col md={3}>
            <Form.Label className="small fw-semibold">
              First Name <span className="text-danger">*</span>
            </Form.Label>
            <Form.Control
              data-field={`${idx}.firstName`}
              type="text"
              placeholder="Enter first name"
              value={p.firstName}
              onChange={(e) => setField(idx, "firstName", e.target.value)}
              isInvalid={!!err("firstName")}
            />
            <Form.Control.Feedback type="invalid">
              {err("firstName")}
            </Form.Control.Feedback>
          </Col>
          <Col md={3}>
            <Form.Label className="small fw-semibold">Middle Name</Form.Label>
            <Form.Control
              type="text"
              placeholder="Enter middle name"
              value={p.middleName}
              onChange={(e) => setField(idx, "middleName", e.target.value)}
            />
          </Col>
          <Col md={3}>
            <Form.Label className="small fw-semibold">
              Last Name <span className="text-danger">*</span>
            </Form.Label>
            <Form.Control
              data-field={`${idx}.lastName`}
              type="text"
              placeholder="Enter last name"
              value={p.lastName}
              onChange={(e) => setField(idx, "lastName", e.target.value)}
              isInvalid={!!err("lastName")}
            />
            <Form.Control.Feedback type="invalid">
              {err("lastName")}
            </Form.Control.Feedback>
          </Col>
        </Row>

        {/* Row 2 — Contact + Email (primary passenger only) */}
        {showContact && (
          <Row className="g-3 mb-2">
            <Col md={6}>
              <Form.Label className="small fw-semibold">
                Contact Number <span className="text-danger">*</span>
              </Form.Label>
              <Form.Control
                data-field={`${idx}.contactNumber`}
                type="tel"
                placeholder="Enter contact number"
                value={p.contactNumber}
                onChange={(e) => setField(idx, "contactNumber", e.target.value)}
                isInvalid={!!err("contactNumber")}
              />
              <Form.Control.Feedback type="invalid">
                {err("contactNumber")}
              </Form.Control.Feedback>
            </Col>
            <Col md={6}>
              <Form.Label className="small fw-semibold">
                Email <span className="text-danger">*</span>
              </Form.Label>
              <Form.Control
                data-field={`${idx}.email`}
                type="email"
                placeholder="Enter email address"
                value={p.email}
                onChange={(e) => setField(idx, "email", e.target.value)}
                isInvalid={!!err("email")}
              />
              <Form.Control.Feedback type="invalid">
                {err("email")}
              </Form.Control.Feedback>
            </Col>
          </Row>
        )}

        {/* Row 3 — DOB + Gender (gender gets 8 cols so 3 radios always fit) */}
        <Row className="g-3 mb-2">
          <Col md={4}>
            <Form.Label className="small fw-semibold">
              Date of Birth <span className="text-danger">*</span>
            </Form.Label>
            <Form.Control
              data-field={`${idx}.dateOfBirth`}
              type="date"
              value={p.dateOfBirth}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setField(idx, "dateOfBirth", e.target.value)}
              isInvalid={!!err("dateOfBirth")}
            />
            <Form.Control.Feedback type="invalid">
              {err("dateOfBirth")}
            </Form.Control.Feedback>
          </Col>
          <Col md={8}>
            <Form.Label className="small fw-semibold">
              Gender <span className="text-danger">*</span>
            </Form.Label>
            <div
              data-field={`${idx}.gender`}
              className="d-flex flex-wrap align-items-center"
              style={{ gap: 20, paddingTop: 6 }}
            >
              {GENDERS.map((g) => (
                <Form.Check
                  key={g}
                  type="radio"
                  id={`gender-${idx}-${g}`}
                  name={`gender-${idx}`}
                  label={g}
                  value={g}
                  checked={p.gender === g}
                  onChange={(e) => setField(idx, "gender", e.target.value)}
                  isInvalid={!!err("gender")}
                  style={{ whiteSpace: "nowrap" }}
                />
              ))}
            </div>
            {err("gender") && (
              <div className="text-danger small mt-1">{err("gender")}</div>
            )}
          </Col>
        </Row>

        {/* Row 4 — Address (full width so long addresses don't wrap awkwardly) */}
        <Row className="g-3">
          <Col md={12}>
            <Form.Label className="small fw-semibold">Address</Form.Label>
            <Form.Control
              as="textarea"
              rows={1}
              placeholder="Enter full address"
              value={p.address}
              onChange={(e) => setField(idx, "address", e.target.value)}
            />
          </Col>
        </Row>

        <FlightTravelDocFields
          idx={idx}
          p={p}
          err={err}
          setField={setField}
          required={needsPassport}
          tripEnd={tripEnd}
          countries={countries}
        />
      </Card.Body>
    </Card>
  );
};

/* ── PaymentSection — the agent's credit limit, the only way to pay for a
 * flight today. Card payment returns with a payment gateway that really
 * charges the card; until then the page must not ask for card details.
 */
const PaymentSection = ({
  payment,
  setPaymentField,
  agentAvailableBalance = null,
  currency = "AED",
}) => (
  <Card className="shadow-sm" style={{ borderRadius: 10 }}>
    <Card.Body>
      <div className="d-flex align-items-center justify-content-between mb-3 flex-wrap">
        <h5 className="mb-0">Payment</h5>
        {agentAvailableBalance != null && (
          <div className="text-muted small">
            Available Balance:{" "}
            <strong className="text-dark">
              {currency} {Number(agentAvailableBalance).toFixed(2)}
            </strong>
          </div>
        )}
      </div>

      <p className="mb-3">
        Payment mode: <strong>Credit Limit</strong>
        <span className="d-block text-muted small">
          The total is taken from the agent's credit when the ticket is issued.
        </span>
      </p>

      <Form.Label className="small fw-semibold">Transaction Reference</Form.Label>
      <Form.Control
        type="text"
        maxLength={100}
        placeholder="Your own reference for this payment"
        value={payment.transactionReference}
        onChange={(e) => setPaymentField("transactionReference", e.target.value)}
      />
      <div className="text-muted small mt-1">Optional.</div>
    </Card.Body>
  </Card>
);

export default FlightBookPage;
