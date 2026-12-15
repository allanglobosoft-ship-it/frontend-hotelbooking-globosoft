import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Select from "react-select";
import {
  Card,
  Row,
  Col,
  Form,
  Button,
  Spinner,
} from "react-bootstrap";
import {
  FaPlaneDeparture,
  FaSearch,
  FaExchangeAlt,
  FaTrash,
} from "react-icons/fa";
import { toast } from "react-hot-toast";
import Sidebar from "../../../components/Sidebar";
import TopBar from "../../../components/TopBar";
import axiosInstance from "../../../components/AxiosInstance";
import { getCurrentActiveRole, getUserRole } from "../../../utils/authSession";
import { fetchCountryOptions } from "../../../utils/countryOptions";
import { isSupplierLogin } from "../../../utils/supplierBookingAccess";
import AgentCreditBalance from "../../../components/AgentCreditBalance";
import AgentSelect from "../../../components/AgentSelect";
import FlightLocationSelect from "./FlightLocationSelect";
import FlightResults from "./FlightResults";
import "../../../styles/HotelSearch.css";
import "./FlightSearch.css";

// Fixed localStorage key used to hand the selected flight recommendation
// from FlightSearch → FlightBestPriceCheck across the tab boundary. Kept
// out of the URL so the destination link stays short (agentId only).
// FlightBestPriceCheck.jsx MUST read from the same key.
const FBPC_PAYLOAD_STORAGE_KEY = "fbpc:pendingPayload";

/* Amadeus cabin codes. Values match backend {@code normalizeCabin} mapping.
 * An empty value (Any Cabin) is the safe default — it tells the backend
 * NOT to send a <travelFlightInfo><cabinId> block, so Amadeus returns
 * recommendations across every cabin the fare is available in (Economy +
 * Premium Economy + Business + First). Sending a specific cabin like "M"
 * on every search silently drops premium fares and cuts the result count
 * (observed: DXB→BOM returned 48 rows in Economy-only vs. 67 with any-cabin). */
const CABIN_OPTIONS = [
  { value: "",  label: "Any Cabin" },
  { value: "M", label: "Economy" },
  { value: "W", label: "Premium Economy" },
  { value: "C", label: "Business" },
  { value: "F", label: "First" },
];

// Amadeus Fare_MasterPricerTravelBoardSearch error codes that mean "no
// flights for this search", not a failure:
//   931 NO ITINERARY FOUND FOR REQUESTED SEGMENT n (no flight combination
//       for the route, e.g. a small regional airport to a distant one)
//   866 NO FARE FOUND FOR REQUESTED ITINERARY
const AMADEUS_NO_RESULT_CODES = ["931", "866"];

const JOURNEY_TYPES = [
  { value: "1", label: "One-way" },
  { value: "2", label: "Round-trip" },
  { value: "3", label: "Multi-city" },
];

// Flight preferred = max number of stops. Values are integers because the
// backend's Amadeus request builder accepts a numeric maxConnections; empty
// string means "no preference" and is preserved as such in the payload.
const FLIGHT_PREFERRED = [
  { value: "0", label: "Non Stop" },
  { value: "1", label: "One Stop" },
  { value: "2", label: "Two Stop" },
];

// dd/MM/yyyy for the backend contract.
const toDdMmYyyy = (isoDate) => {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
};

// Each leg keeps the picked suggestion object so the display line survives
// re-renders (and a swap correctly moves the full object across).
const emptyLeg = () => ({ fromLoc: null, toLoc: null, departure: "" });

const FlightSearch = () => {
  const navigate = useNavigate();
  const [journeyType, setJourneyType] = useState("1");
  const [legs, setLegs] = useState([emptyLeg()]);
  const [adult, setAdult] = useState("1");
  const [children, setChildren] = useState("0");
  const [infant, setInfant] = useState("0");
  // Default to "Any Cabin" (blank) — see CABIN_OPTIONS comment for why.
  // The user can still narrow via the Class dropdown when they want to.
  const [classOfService, setClassOfService] = useState("");
  // Nationality: the picked react-select option (see fetchCountryOptions);
  // its code is sent as the request payload's nativeCountry value, and the
  // booking page starts every passenger with it.
  const [nativeCountry, setNativeCountry] = useState(null);
  const [nationalityList, setNationalityList] = useState([]);
  const [isNationalityLoading, setIsNationalityLoading] = useState(false);
  const countrySearchTimerRef = useRef(null);

  // Load the default nationality list as soon as the page opens, like
  // HotelSearch does, so the options are ready on first click.
  useEffect(() => {
    let cancelled = false;
    setIsNationalityLoading(true);
    fetchCountryOptions()
      .then((options) => { if (!cancelled) setNationalityList(options); })
      .catch(() => { if (!cancelled) setNationalityList([]); })
      .finally(() => { if (!cancelled) setIsNationalityLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Typing 2+ characters searches the country master (300ms debounce, as on
  // HotelSearch); shorter input just filters the options already loaded.
  const handleCountryInputChange = (inputValue) => {
    if (inputValue.length < 2) return;
    clearTimeout(countrySearchTimerRef.current);
    countrySearchTimerRef.current = setTimeout(async () => {
      setIsNationalityLoading(true);
      try {
        setNationalityList(await fetchCountryOptions(inputValue));
      } catch {
        setNationalityList([]);
      } finally {
        setIsNationalityLoading(false);
      }
    }, 300);
  };
  const [flightType, setFlightType] = useState("");
  const [agentId, setAgentId] = useState("");
  const [agents, setAgents] = useState([]);

  // Agent is mandatory, as on /new-booking/hotel — except for agent and
  // supplier logins, which book under their own account and are never
  // required to pick one (same rule as HotelSearch's validateForm).
  const activeRole = getCurrentActiveRole().trim().toUpperCase();
  const storedRoles = getUserRole().toUpperCase();
  const isAgentRole = activeRole
    ? activeRole === "AGENT"
    : storedRoles.includes("AGENT") && !storedRoles.includes("ADMIN");
  const agentRequired = !isAgentRole && !isSupplierLogin();

  // Selected agent's available balance, shown under the Agent field. Same
  // endpoint, figure and currency as HotelSearch. Only for logins that pick
  // an agent: the endpoint always answers an agent login with its own
  // balance, which AgentCreditBalance already shows in the heading row.
  const balanceAgentId = agentRequired ? agentId : "";
  const [agentBalance, setAgentBalance] = useState(null);
  const [agentBalanceCurrency, setAgentBalanceCurrency] = useState("AED");
  const [agentBalanceLoading, setAgentBalanceLoading] = useState(false);

  useEffect(() => {
    setAgentBalance(null);
    setAgentBalanceCurrency("AED");
    if (!balanceAgentId) {
      setAgentBalanceLoading(false);
      return undefined;
    }
    let cancelled = false;
    setAgentBalanceLoading(true);
    axiosInstance
      .get(`/api/agent-credit-limit/agent/${balanceAgentId}`)
      .then((res) => {
        if (cancelled) return;
        // Agent-currency figure first; the AED one when it is missing.
        const converted = res?.data?.availableCreditLimitInAgentCurrency;
        setAgentBalance(converted ?? res?.data?.availableCreditLimit ?? null);
        setAgentBalanceCurrency(
          converted != null ? res?.data?.currencyCode || "AED" : "AED",
        );
      })
      .catch(() => {
        if (!cancelled) setAgentBalance(null);
      })
      .finally(() => {
        if (!cancelled) setAgentBalanceLoading(false);
      });
    return () => { cancelled = true; };
  }, [balanceAgentId]);

  // Load the active agent list once — same endpoint HotelSearch uses so the
  // list stays consistent across booking pages. Failure is silent; the picker
  // just shows an empty option list. Response is guarded (array-only) and
  // no cap is applied — HotelSearch uses this same endpoint without issue,
  // so the list size is known-safe for react-select rendering.
  useEffect(() => {
    let cancelled = false;
    axiosInstance
      .get("/api/agent?activeOnly=true")
      .then((res) => {
        if (cancelled) return;
        const data = Array.isArray(res.data) ? res.data : [];
        setAgents(data);
      })
      .catch(() => { if (!cancelled) setAgents([]); });
    return () => { cancelled = true; };
  }, []);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  // Mirrors HotelSearch's collapse-to-summary-bar pattern: once a search
  // completes, the full form gives way to a compact strip with a "Modify
  // Search" button. Set true to re-expand; a fresh search always collapses
  // it again (see `search()` below).
  const [isEditingSearch, setIsEditingSearch] = useState(false);

  // Round-trip is a 2-leg one-way + return; keep the legs array in sync
  // with the journey type in BOTH directions — expand when switching to a
  // wider type, and trim when switching to a narrower one. Without the
  // trim, a user who added 4 legs on Multi-city and then switched back to
  // Round-trip would still POST 4 legs to Amadeus, silently over-searching.
  // Per-field validation errors, shown the way /new-booking/hotel shows them:
  // a red border on the field plus a red message under it, cleared as soon
  // as the field is filled. Route fields are keyed per row, e.g.
  // "fromLoc-0", "toLoc-1", "departure-0"; the rest by name.
  const [errors, setErrors] = useState({});
  const clearError = (field) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const { [field]: _omit, ...rest } = prev;
      return rest;
    });
  };
  // Drops every per-row route error (their keys end in "-<row>").
  const clearRouteErrors = () =>
    setErrors((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([k]) => !/-\d+$/.test(k))),
    );

  const onJourneyTypeChange = (v) => {
    setJourneyType(v);
    clearError("returnDate");
    if (v === "1") {
      // One-way: exactly 1 leg; keep the first if the user already picked one.
      setLegs(legs.length ? [legs[0]] : [emptyLeg()]);
    } else if (v === "2") {
      // Round-trip: exactly 2 legs. Grow to 2 if shorter; truncate to 2 if longer.
      if (legs.length < 2) setLegs([legs[0] || emptyLeg(), emptyLeg()]);
      else if (legs.length > 2) setLegs(legs.slice(0, 2));
    } else if (v === "3" && legs.length < 2) {
      // Multi-city needs at least 2 legs; expand from 1.
      setLegs([legs[0] || emptyLeg(), emptyLeg()]);
    }
  };

  const updateLeg = (idx, field, value) => {
    setLegs((prev) => prev.map((leg, i) => (i === idx ? { ...leg, [field]: value } : leg)));
    if (value) clearError(`${field}-${idx}`);
  };

  const swapLeg = (idx) => {
    setLegs((prev) =>
      prev.map((leg, i) => (i === idx ? { ...leg, fromLoc: leg.toLoc, toLoc: leg.fromLoc } : leg)),
    );
    // The From/To messages no longer match their fields; Search re-checks.
    clearError(`fromLoc-${idx}`);
    clearError(`toLoc-${idx}`);
  };

  const addLeg = () => setLegs((prev) => [...prev, emptyLeg()]);
  const removeLeg = (idx) => {
    setLegs((prev) => prev.filter((_, i) => i !== idx));
    // Row numbers shift, so per-row errors would land on the wrong row.
    clearRouteErrors();
  };

  // Round-trip: the user only fills the outbound route + a return date; the
  // return leg is the outbound reversed.
  const effectiveLegs =
    journeyType === "2"
      ? [
          legs[0],
          { fromLoc: legs[0]?.toLoc, toLoc: legs[0]?.fromLoc, departure: legs[1]?.departure || "" },
        ]
      : legs;

  // Returns { field: message } for every required field that is missing or
  // wrong — empty when the search can go ahead (same shape as HotelSearch's
  // validateForm). Only the rows on screen are checked: on Round-trip the
  // return leg is the outbound reversed, so row 0 + Return Date cover it.
  // Messages are kept short so each fits on one line under its field.
  const validate = () => {
    const e = {};
    if (agentRequired && !agentId) e.agent = "Agent is required";
    if (!nativeCountry) e.nationality = "Nationality is required";
    const shownLegs = journeyType === "2" ? legs.slice(0, 1) : legs;
    shownLegs.forEach((l, i) => {
      const from = (l.fromLoc?.airportcode || "").toUpperCase();
      const to = (l.toLoc?.airportcode || "").toUpperCase();
      if (!from) e[`fromLoc-${i}`] = "Origin is required";
      if (!to) e[`toLoc-${i}`] = "Destination is required";
      else if (from && from === to) e[`toLoc-${i}`] = "Same as the origin airport";
      if (!l.departure) e[`departure-${i}`] = "Departure date is required";
    });
    if (journeyType === "2") {
      if (!legs[1]?.departure) e.returnDate = "Return date is required";
      else if (legs[0]?.departure && legs[1].departure < legs[0].departure)
        e.returnDate = "Return is before departure";
    }
    if (!(Number(adult) >= 1)) e.adult = "At least 1 adult is required";
    return e;
  };

  const search = async (e) => {
    e?.preventDefault();
    const formErrors = validate();
    if (Object.keys(formErrors).length > 0) {
      setErrors(formErrors);
      return;
    }
    setErrors({});

    const payload = {
      originDtls: effectiveLegs.map((l) => ({
        from: (l.fromLoc?.airportcode || "").toUpperCase(),
        to: (l.toLoc?.airportcode || "").toUpperCase(),
        departure: toDdMmYyyy(l.departure),
      })),
      journeyType,
      adult,
      children,
      infant,
      classOfService,
      childrenAge: [],
      agent_id: agentId,
      infantAge: [],
      nativeCountry: nativeCountry?.code || "",
      flightType,
    };

    setLoading(true);
    setError(null);
    setResults([]);
    setSearched(true);
    setIsEditingSearch(false);
    try {
      // Override AxiosInstance's global 30s timeout — a busy long-haul
      // route can legitimately take Amadeus 40s+ to price (observed:
      // 46.7s for a CDG-BOM search with 56 recommendations across 17
      // airlines), well past the 30s default but still under the
      // backend's own 60s Amadeus read-timeout. Without this the frontend
      // gives up on a search that was about to succeed.
      const res = await axiosInstance.post("/api/amadeus/search", payload, {
        timeout: 90000,
      });
      const data = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
      setResults(data);
      if (!data.length) toast("No flights found for the selected criteria.", { icon: "ℹ️" });
    } catch (err) {
      // Amadeus answers "no flights for this route/date" with an error code
      // (the backend relays it as HTTP 502 + amadeusErrorCode). That is a
      // valid empty result, not a failure: show the same "No flights found"
      // state as an empty list. Any other error still shows "Search failed".
      const amadeusCode = String(err?.response?.data?.amadeusErrorCode ?? "");
      if (AMADEUS_NO_RESULT_CODES.includes(amadeusCode)) {
        toast("No flights found for the selected criteria.", { icon: "ℹ️" });
        return;
      }
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        "Flight search failed. Please try again.";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const canRemoveLeg = journeyType === "3" && legs.length > 1;
  const showAddLeg = journeyType === "3";
  // Collapse the full form into the sticky summary strip once a search has
  // completed, unless the user explicitly chose to modify it — same rule
  // HotelSearch uses (see `collapseSearch` there).
  const collapseSearch = searched && !loading && !isEditingSearch;
  const journeyTypeLabel =
    JOURNEY_TYPES.find((o) => o.value === journeyType)?.label || "";
  // Short "CODE" or "City (CODE)" label for a leg endpoint — mirrors the
  // compact chip style HotelSearch uses for its destination.
  const legEndpointLabel = (loc) =>
    loc ? (loc.referencecity ? `${loc.referencecity} (${loc.airportcode})` : loc.airportcode) : "";
  const paxSummary = (() => {
    const a = Number(adult) || 0;
    const c = Number(children) || 0;
    const i = Number(infant) || 0;
    const parts = [`${a} adult${a === 1 ? "" : "s"}`];
    if (c) parts.push(`${c} child${c === 1 ? "" : "ren"}`);
    if (i) parts.push(`${i} infant${i === 1 ? "" : "s"}`);
    return parts.join(", ");
  })();

  return (
    <div className="min-vh-100 bg-light d-flex flex-column">
      <TopBar />
      {/* Page shell mirrors HotelSearch: flex-column page, sidebar + main,
          `p-4 hs-page` gutters and the shared `bg-light` surface. The old
          inline flex/padding/background gave this page a different gutter
          and a grey that did not match the rest of New Booking. */}
      <div className="d-flex flex-grow-1">
        <Sidebar />
        <main className="flex-grow-1 p-4 hs-page">

          {/* ── Collapsed sticky search summary strip ──
              Shown once a search has completed. "Modify Search" re-expands
              the full form below by flipping isEditingSearch — same pattern
              as HotelSearch's hs-summary-bar. */}
          {collapseSearch && (
            <div className="hs-summary-bar">
              <Button
                type="button"
                className="hs-summary-modify"
                onClick={() => {
                  setIsEditingSearch(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                <FaSearch className="me-2" />
                Modify Search
              </Button>
              <div className="hs-summary-chips">
                <span className="hs-summary-chip hs-summary-chip-main">
                  {(journeyType === "2" ? legs.slice(0, 1) : legs)
                    .map((l) => `${legEndpointLabel(l.fromLoc)} → ${legEndpointLabel(l.toLoc)}`)
                    .join("  |  ")}
                </span>
                {legs[0]?.departure && (
                  <span className="hs-summary-chip">
                    {legs[0].departure}
                    {journeyType === "2" && legs[1]?.departure ? ` → ${legs[1].departure}` : ""}
                  </span>
                )}
                <span className="hs-summary-chip">{journeyTypeLabel}</span>
                <span className="hs-summary-chip">{paxSummary}</span>
              </div>
            </div>
          )}

          {!collapseSearch && (
          <Card className="shadow-sm rounded-xl search-card-modern bg-white mb-4 fs-flight-card">
            <Card.Body className="p-4">
              <div className="mb-4 text-start d-flex justify-content-between align-items-start flex-wrap gap-2">
                <div>
                  <h2 className="fw-semibold text-primary mb-1 d-inline-flex align-items-center gap-2">
                    <FaPlaneDeparture /> Flight Search
                  </h2>
                  <p className="text-muted mb-0">
                    Search live flight availability powered by Amadeus.
                  </p>
                </div>
                <AgentCreditBalance />
              </div>

              <Form onSubmit={search}>
                {/* Row 1 — who & what: Agent / Nationality / Journey Type (4/4/4) */}
                <Row className="g-4">
                  <Col lg={4} md={6}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">
                        Agent {agentRequired && <span className="text-danger">*</span>}
                      </Form.Label>
                      <AgentSelect
                        agents={agents}
                        value={agentId}
                        isInvalid={!!errors.agent}
                        onChange={(v) => {
                          setAgentId(v);
                          if (v) clearError("agent");
                        }}
                        placeholder="Select agent"
                      />
                      {errors.agent && (
                        <div className="text-danger small mt-1">{errors.agent}</div>
                      )}
                      {balanceAgentId && (
                        <div className="mt-1 small">
                          {agentBalanceLoading ? (
                            <span className="text-muted">
                              Loading available balance…
                            </span>
                          ) : agentBalance != null ? (
                            <span className="fw-semibold" style={{ color: "#dc3545" }}>
                              Available Balance: {Number(agentBalance).toFixed(2)} {agentBalanceCurrency}
                            </span>
                          ) : (
                            <span className="text-muted">
                              Available balance unavailable
                            </span>
                          )}
                        </div>
                      )}
                    </Form.Group>
                  </Col>
                  <Col lg={4} md={6}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">
                        Nationality <span className="text-danger">*</span>
                      </Form.Label>
                      <Select
                        options={nationalityList}
                        value={nativeCountry}
                        onChange={(option) => {
                          setNativeCountry(option);
                          if (option) clearError("nationality");
                        }}
                        onInputChange={handleCountryInputChange}
                        isLoading={isNationalityLoading}
                        placeholder="Select nationality"
                        isSearchable
                        isClearable
                        className="modern-select"
                        menuPortalTarget={document.body}
                        styles={{
                          menuPortal: (base) => ({ ...base, zIndex: 9999 }),
                          // Red invalid border matches AgentSelect's isInvalid look.
                          control: (base) => ({
                            ...base,
                            minHeight: "42px",
                            border: `1px solid ${errors.nationality ? "#dc3545" : "#dee2e6"}`,
                            boxShadow: errors.nationality
                              ? "0 0 0 0.15rem rgba(220,53,69,.15)"
                              : base.boxShadow,
                            "&:hover": {
                              borderColor: errors.nationality ? "#dc3545" : "#86b7fe",
                            },
                          }),
                        }}
                      />
                      {errors.nationality && (
                        <div className="text-danger small mt-1">{errors.nationality}</div>
                      )}
                    </Form.Group>
                  </Col>
                  <Col lg={4} md={6}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">Journey Type</Form.Label>
                      <div className="fs-journey-toggle" role="radiogroup">
                        {JOURNEY_TYPES.map((o) => (
                          <button
                            key={o.value}
                            type="button"
                            role="radio"
                            aria-checked={journeyType === o.value}
                            className={`fs-journey-btn${journeyType === o.value ? " active" : ""}`}
                            onClick={() => onJourneyTypeChange(o.value)}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </Form.Group>
                  </Col>
                </Row>

                {/* Row 2+ — routes. Round-trip shows one route + Return date. */}
                {(journeyType === "2" ? legs.slice(0, 1) : legs).map((leg, idx) => {
                  // The row is bottom-aligned (so a wrapped label never
                  // pushes its input out of line). When any field in it has
                  // an error, every column gets a message line — blank where
                  // there is no error — so the inputs stay level.
                  const rowHasError = [
                    errors[`fromLoc-${idx}`],
                    errors[`toLoc-${idx}`],
                    errors[`departure-${idx}`],
                    journeyType === "2" ? errors.returnDate : null,
                  ].some(Boolean);
                  const errorLine = (msg) =>
                    rowHasError && (
                      <div className="text-danger small mt-1">{msg || " "}</div>
                    );
                  return (
                  <Row className="g-4 mt-0 align-items-end" key={idx}>
                    <Col lg={journeyType === "3" ? 4 : 3} md={6}>
                      <Form.Group>
                        <Form.Label className="fw-semibold text-dark">
                          {journeyType === "3" ? `From (Flight ${idx + 1})` : "From"}{" "}
                          <span className="text-danger">*</span>
                        </Form.Label>
                        {/* Swap button is anchored to the input, not the
                            group, so a message below doesn't move it. */}
                        <div className="fs-route-from">
                          <FlightLocationSelect
                            label={null}
                            placeholder="City or airport (e.g. DXB, Dubai)"
                            value={leg.fromLoc}
                            excludeCode={leg.toLoc?.airportcode}
                            isInvalid={!!errors[`fromLoc-${idx}`]}
                            onChange={(s) => updateLeg(idx, "fromLoc", s)}
                          />
                          <button
                            type="button"
                            className="fs-swap-btn"
                            title="Swap origin and destination"
                            onClick={() => swapLeg(idx)}
                          >
                            <FaExchangeAlt />
                          </button>
                        </div>
                        {errorLine(errors[`fromLoc-${idx}`])}
                      </Form.Group>
                    </Col>
                    <Col lg={journeyType === "3" ? 4 : 3} md={6}>
                      <Form.Group>
                        <Form.Label className="fw-semibold text-dark">
                          To <span className="text-danger">*</span>
                        </Form.Label>
                        <FlightLocationSelect
                          label={null}
                          placeholder="City or airport (e.g. BOM, Mumbai)"
                          value={leg.toLoc}
                          excludeCode={leg.fromLoc?.airportcode}
                          isInvalid={!!errors[`toLoc-${idx}`]}
                          onChange={(s) => updateLeg(idx, "toLoc", s)}
                        />
                        {errorLine(errors[`toLoc-${idx}`])}
                      </Form.Group>
                    </Col>
                    <Col lg={3} md={6}>
                      <Form.Group>
                        <Form.Label className="fw-semibold text-dark">
                          Departure Date <span className="text-danger">*</span>
                        </Form.Label>
                        <Form.Control
                          type="date"
                          className="form-control-modern fs-control"
                          value={leg.departure}
                          isInvalid={!!errors[`departure-${idx}`]}
                          min={
                            (journeyType === "3" && idx > 0 && legs[idx - 1]?.departure) ||
                            new Date().toISOString().slice(0, 10)
                          }
                          onChange={(e) => updateLeg(idx, "departure", e.target.value)}
                        />
                        {errorLine(errors[`departure-${idx}`])}
                      </Form.Group>
                    </Col>
                    {journeyType === "3" ? (
                      <Col lg={1} md={6} className="d-flex flex-column">
                        {canRemoveLeg && (
                          <Button
                            variant="outline-danger"
                            type="button"
                            className="fs-control w-100"
                            title="Remove this flight"
                            onClick={() => removeLeg(idx)}
                          >
                            <FaTrash />
                          </Button>
                        )}
                        {errorLine(null)}
                      </Col>
                    ) : (
                      <Col lg={3} md={6}>
                        <Form.Group>
                          <Form.Label className="fw-semibold text-dark">
                            Return Date
                            {/* Required only on Round-trip (validate() checks it then). */}
                            {journeyType === "2" && <span className="text-danger"> *</span>}
                            {journeyType === "1" && (
                              <span className="text-muted small fw-normal"> (round-trip only)</span>
                            )}
                          </Form.Label>
                          <Form.Control
                            type="date"
                            className="form-control-modern fs-control"
                            value={journeyType === "2" ? legs[1]?.departure || "" : ""}
                            isInvalid={journeyType === "2" && !!errors.returnDate}
                            min={leg.departure || new Date().toISOString().slice(0, 10)}
                            onFocus={() => {
                              if (journeyType === "1") onJourneyTypeChange("2");
                            }}
                            onChange={(e) => {
                              if (journeyType !== "2") onJourneyTypeChange("2");
                              setLegs((prev) => {
                                const next = [...prev];
                                next[1] = { ...(next[1] || emptyLeg()), departure: e.target.value };
                                return next;
                              });
                              if (e.target.value) clearError("returnDate");
                            }}
                          />
                          {errorLine(journeyType === "2" ? errors.returnDate : null)}
                        </Form.Group>
                      </Col>
                    )}
                  </Row>
                  );
                })}

                {showAddLeg && (
                  <div className="mt-3">
                    <Button
                      variant="outline-primary"
                      size="sm"
                      type="button"
                      onClick={addLeg}
                      disabled={legs.length >= 6}
                    >
                      + Add another flight
                    </Button>
                  </div>
                )}

                {/* Row 3 — cabin, passengers, stops (3/2/2/2/3) */}
                <Row className="g-4 mt-0">
                  <Col lg={3} md={6}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">Class</Form.Label>
                      <Form.Select
                        className="form-control-modern fs-control"
                        value={classOfService}
                        onChange={(e) => setClassOfService(e.target.value)}
                      >
                        {CABIN_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                  <Col lg={2} md={4} xs={4}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">
                        Adults <span className="text-danger">*</span>{" "}
                        <span className="text-muted small fw-normal">(12+)</span>
                      </Form.Label>
                      <Form.Control
                        type="number" min={1} max={9}
                        className="form-control-modern fs-control"
                        value={adult}
                        isInvalid={!!errors.adult}
                        onChange={(e) => {
                          setAdult(e.target.value);
                          if (Number(e.target.value) >= 1) clearError("adult");
                        }}
                      />
                      {errors.adult && (
                        <div className="text-danger small mt-1">{errors.adult}</div>
                      )}
                    </Form.Group>
                  </Col>
                  <Col lg={2} md={4} xs={4}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">
                        Children <span className="text-muted small fw-normal">(2–11)</span>
                      </Form.Label>
                      <Form.Control
                        type="number" min={0} max={9}
                        className="form-control-modern fs-control"
                        value={children}
                        onChange={(e) => setChildren(e.target.value)}
                      />
                    </Form.Group>
                  </Col>
                  <Col lg={2} md={4} xs={4}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">
                        Infants <span className="text-muted small fw-normal">(&lt;2)</span>
                      </Form.Label>
                      <Form.Control
                        type="number" min={0} max={Number(adult) || 1}
                        className="form-control-modern fs-control"
                        value={infant}
                        onChange={(e) => setInfant(e.target.value)}
                      />
                    </Form.Group>
                  </Col>
                  <Col lg={3} md={12}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">Stops</Form.Label>
                      <Form.Select
                        className="form-control-modern fs-control"
                        value={flightType}
                        onChange={(e) => setFlightType(e.target.value)}
                      >
                        <option value="">Any</option>
                        {FLIGHT_PREFERRED.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                </Row>

                <Row className="mt-4">
                  <Col className="d-flex justify-content-center gap-3">
                    <Button
                      type="submit"
                      className="btn-search-modern"
                      disabled={loading}
                      size="lg"
                    >
                      {loading ? (
                        <>
                          <Spinner animation="border" size="sm" className="me-2" />
                          Searching...
                        </>
                      ) : (
                        <>
                          <FaSearch className="me-2" />
                          SEARCH FLIGHTS
                        </>
                      )}
                    </Button>
                  </Col>
                </Row>
              </Form>
            </Card.Body>
          </Card>
          )}

          <FlightResults
            loading={loading}
            error={error}
            searched={searched}
            results={results}
            onSelect={(rec) => {
              // "View Fares" opens in a new tab so the agent can keep
              // comparing search results without losing their place. A new
              // tab from window.open has no access to React Router's
              // in-memory navigation state, so the payload can't travel via
              // `navigate(path, {state})` like it used to when this stayed
              // in the same tab — it's stashed in localStorage instead
              // (shared across all tabs of this origin, unlike
              // sessionStorage which browsers only copy into a new tab
              // inconsistently). Stored under the fixed key
              // FBPC_PAYLOAD_STORAGE_KEY so the URL stays clean (no
              // dataKey query param); the destination reads it once on
              // mount and removes it immediately so nothing accumulates.
              // Trade-off: only ONE "View Fares" click can be in flight at
              // a time — a second click before the first tab consumes will
              // overwrite the payload.
              const payload = {
                rec,
                pax: {
                  adult: Number(adult) || 1,
                  children: Number(children) || 0,
                  infant: Number(infant) || 0,
                },
                fareCurrency: rec?.pricing?.currency || null,
                nationality: nativeCountry,
              };
              try {
                localStorage.setItem(
                  FBPC_PAYLOAD_STORAGE_KEY,
                  JSON.stringify(payload),
                );
              } catch (e) {
                toast.error("Could not open fare details — please try again.");
                return;
              }
              const params = new URLSearchParams();
              if (agentId) params.set("agentId", agentId);
              const qs = params.toString();
              window.open(
                `/new-booking/flightBestPriceCheck${qs ? `?${qs}` : ""}`,
                "_blank",
              );
            }}
          />
        </main>
      </div>
    </div>
  );
};

export default FlightSearch;
