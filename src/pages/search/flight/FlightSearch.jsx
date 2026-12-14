import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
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
import AgentCreditBalance from "../../../components/AgentCreditBalance";
import AgentSelect from "../../../components/AgentSelect";
import FlightLocationSelect from "./FlightLocationSelect";
import CountrySelect from "./CountrySelect";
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
  // Native country is now a full CountrySuggestion object so the dropdown
  // can render the selected name back to the user; we send its code as the
  // request payload's nativeCountry value.
  const [nativeCountry, setNativeCountry] = useState(null);
  const [flightType, setFlightType] = useState("");
  const [agentId, setAgentId] = useState("");
  const [agents, setAgents] = useState([]);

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
  const onJourneyTypeChange = (v) => {
    setJourneyType(v);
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
  };

  const swapLeg = (idx) => {
    setLegs((prev) =>
      prev.map((leg, i) => (i === idx ? { ...leg, fromLoc: leg.toLoc, toLoc: leg.fromLoc } : leg)),
    );
  };

  const addLeg = () => setLegs((prev) => [...prev, emptyLeg()]);
  const removeLeg = (idx) => setLegs((prev) => prev.filter((_, i) => i !== idx));

  // Round-trip: the user only fills the outbound route + a return date; the
  // return leg is the outbound reversed.
  const effectiveLegs =
    journeyType === "2"
      ? [
          legs[0],
          { fromLoc: legs[0]?.toLoc, toLoc: legs[0]?.fromLoc, departure: legs[1]?.departure || "" },
        ]
      : legs;

  const validate = () => {
    if (!legs.length) return "At least one route is required.";
    if (journeyType === "2") {
      if (!legs[1]?.departure) return "Return date is required.";
      if (legs[0]?.departure && legs[1].departure < legs[0].departure)
        return "Return date cannot be before the departure date.";
    }
    for (let i = 0; i < effectiveLegs.length; i++) {
      const l = effectiveLegs[i];
      if (!l.fromLoc?.airportcode) return `Please pick an origin (row ${i + 1}) from the suggestions.`;
      if (!l.toLoc?.airportcode) return `Please pick a destination (row ${i + 1}) from the suggestions.`;
      if (l.fromLoc.airportcode.toUpperCase() === l.toLoc.airportcode.toUpperCase())
        return `Origin and destination cannot be the same airport (row ${i + 1}).`;
      if (!l.departure) return `Departure date (row ${i + 1}) is required.`;
    }
    if (Number(adult) < 1) return "At least one adult is required.";
    return null;
  };

  const search = async (e) => {
    e?.preventDefault();
    const problem = validate();
    if (problem) {
      toast.error(problem);
      return;
    }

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
                      <Form.Label className="fw-semibold text-dark">Agent</Form.Label>
                      <AgentSelect
                        agents={agents}
                        value={agentId}
                        onChange={(v) => setAgentId(v)}
                        placeholder="Select agent"
                      />
                    </Form.Group>
                  </Col>
                  <Col lg={4} md={6}>
                    <Form.Group>
                      <Form.Label className="fw-semibold text-dark">Nationality</Form.Label>
                      <CountrySelect
                        label={null}
                        placeholder="Select nationality"
                        value={nativeCountry}
                        onChange={setNativeCountry}
                      />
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
                {(journeyType === "2" ? legs.slice(0, 1) : legs).map((leg, idx) => (
                  <Row className="g-4 mt-0 align-items-end" key={idx}>
                    <Col lg={journeyType === "3" ? 4 : 3} md={6}>
                      <Form.Group className="fs-route-from">
                        <Form.Label className="fw-semibold text-dark">
                          {journeyType === "3" ? `From (Flight ${idx + 1})` : "From"}
                        </Form.Label>
                        <FlightLocationSelect
                          label={null}
                          placeholder="City or airport (e.g. DXB, Dubai)"
                          value={leg.fromLoc}
                          excludeCode={leg.toLoc?.airportcode}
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
                      </Form.Group>
                    </Col>
                    <Col lg={journeyType === "3" ? 4 : 3} md={6}>
                      <Form.Group>
                        <Form.Label className="fw-semibold text-dark">To</Form.Label>
                        <FlightLocationSelect
                          label={null}
                          placeholder="City or airport (e.g. BOM, Mumbai)"
                          value={leg.toLoc}
                          excludeCode={leg.fromLoc?.airportcode}
                          onChange={(s) => updateLeg(idx, "toLoc", s)}
                        />
                      </Form.Group>
                    </Col>
                    <Col lg={3} md={6}>
                      <Form.Group>
                        <Form.Label className="fw-semibold text-dark">Departure Date</Form.Label>
                        <Form.Control
                          type="date"
                          className="form-control-modern fs-control"
                          value={leg.departure}
                          min={
                            (journeyType === "3" && idx > 0 && legs[idx - 1]?.departure) ||
                            new Date().toISOString().slice(0, 10)
                          }
                          onChange={(e) => updateLeg(idx, "departure", e.target.value)}
                        />
                      </Form.Group>
                    </Col>
                    {journeyType === "3" ? (
                      <Col lg={1} md={6} className="d-flex">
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
                      </Col>
                    ) : (
                      <Col lg={3} md={6}>
                        <Form.Group>
                          <Form.Label className="fw-semibold text-dark">
                            Return Date
                            {journeyType === "1" && (
                              <span className="text-muted small fw-normal"> (round-trip only)</span>
                            )}
                          </Form.Label>
                          <Form.Control
                            type="date"
                            className="form-control-modern fs-control"
                            value={journeyType === "2" ? legs[1]?.departure || "" : ""}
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
                            }}
                          />
                        </Form.Group>
                      </Col>
                    )}
                  </Row>
                ))}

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
                        Adults <span className="text-muted small fw-normal">(12+)</span>
                      </Form.Label>
                      <Form.Control
                        type="number" min={1} max={9}
                        className="form-control-modern fs-control"
                        value={adult}
                        onChange={(e) => setAdult(e.target.value)}
                      />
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
