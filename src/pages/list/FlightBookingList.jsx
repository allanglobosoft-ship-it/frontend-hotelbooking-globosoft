import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Col,
  Container,
  Form,
  InputGroup,
  Modal,
  Pagination,
  Row,
  Spinner,
  Table,
} from "react-bootstrap";
import {
  FaArrowLeft,
  FaBan,
  FaExclamationCircle,
  FaEye,
  FaInbox,
  FaSearch,
  FaSyncAlt,
  FaUser,
  FaUsers,
} from "react-icons/fa";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";

import Sidebar from "../../components/Sidebar";
import TopBar from "../../components/TopBar";
import axiosInstance from "../../components/AxiosInstance";
import DashboardRedirections from "../../components/DashboardRedirections";
import FlightBookingExtras from "./FlightBookingExtras";
import { getCurrentActiveRole } from "../../utils/authSession";
import { getPaginationItems } from "../../utils/paginationItems";
// The look shared by every booking list (.hbl-modern) and the rounded pager
// (.pagination-modern), as on the Hotel Booking List.
import "../../styles/HotelBookingListModern.css";
import "../../styles/HotelSearch.css";

const PER_PAGE_OPTIONS = [10, 25, 50, 100];

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const FIRST_YEAR = 2020;
const YEARS = Array.from(
  { length: new Date().getFullYear() - FIRST_YEAR + 1 },
  (_, i) => FIRST_YEAR + i,
);

// Same text colours as the Hotel Booking List: green settled, orange still
// open, red cancelled, grey for anything else.
const GREEN = "#06a301";
const ORANGE = "#e67e22";
const RED = "#dc3545";
const GREY = "#6c757d";
const VIEW_BLUE = "#007bff";

const STATUS = {
  PERSISTED: { label: "Confirmed", color: GREEN, bg: "success" },
  PENDING_SAVE: { label: "Pending Save", color: ORANGE, bg: "warning" },
  CANCELLED: { label: "Cancelled", color: RED, bg: "danger" },
};

const PAYMENT_STATUS = {
  PAID: { label: "Paid", color: GREEN },
  PENDING: { label: "Payment Pending", color: ORANGE },
  REFUNDED: { label: "Refunded", color: GREY },
};

const PAYMENT_MODES = {
  CARD: "Card",
  CREDITLIMIT: "Credit Limit Payment",
};

const TRIP_LABELS = {
  ONE_WAY: "One way",
  ROUND_TRIP: "Round trip",
  MULTI_CITY: "Multi-city",
};

// .hbl-modern styles the cells; these are the few things it leaves to the page.
const HEAD_CELL = { whiteSpace: "normal", lineHeight: 1.2 };
const CELL = { fontSize: "0.8rem", lineHeight: 1.4, wordBreak: "break-word" };
const CENTER_CELL = { ...CELL, textAlign: "center" };

const FILTER_TITLE = {
  className: "mb-2 fw-bold text-dark",
  style: { fontSize: "0.85rem", letterSpacing: "0.4px" },
};
const MODAL_HEADER = {
  backgroundColor: "#fff",
  borderBottom: "2px solid #e9ecef",
};
const MODAL_FOOTER = {
  backgroundColor: "#f8f9fa",
  borderTop: "1px solid #dee2e6",
};

/**
 * Agent-facing list of flight bookings persisted by /api/amadeus/bookFlight.
 *
 * <p>Same look and layout as {@code HotelBookingList}. Search, filters and
 * paging run in the browser, which is enough for a single agent's history.
 */
const FlightBookingList = () => {
  const navigate = useNavigate();

  const [role] = useState(() =>
    sessionStorage.getItem("currentActiveRole")?.toLowerCase() || null,
  );
  const [userId] = useState(() => {
    const stored = sessionStorage.getItem("userId");
    return stored && stored !== "null" ? stored : null;
  });

  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [bookDateFilter, setBookDateFilter] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [detailTarget, setDetailTarget] = useState(null);
  const [passengersTarget, setPassengersTarget] = useState(null);

  // Admin sees every booking; any other role is scoped to their own agentId.
  // Same rule as the hotel list — see HotelBookingList.jsx auth-scope logic.
  const isAdmin = role === "admin" || role === "administrator";

  const fetchBookings = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const params = {};
        if (!isAdmin && userId) params.agentId = userId;
        const res = await axiosInstance.get("/api/amadeus/flight-bookings", {
          params,
        });
        setBookings(Array.isArray(res.data) ? res.data : []);
      } catch (err) {
        const msg =
          err?.response?.data?.message ||
          err?.message ||
          "Failed to load bookings";
        toast.error(msg);
        setBookings([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAdmin, userId],
  );

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  // ── Client-side filter + paginate ────────────────────────────────────
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== "ALL" && b.status !== statusFilter) return false;
      const day = isoDay(b.createdAt);
      const [year, month] = day.split("-");
      if (bookDateFilter && day !== bookDateFilter) return false;
      if (selectedMonth && Number(month) !== Number(selectedMonth)) return false;
      if (selectedYear && Number(year) !== Number(selectedYear)) return false;
      if (!q) return true;
      const hay = [
        b.pnrRecordLocator,
        b.primaryPassengerName,
        ...(b.passengers || []).map((p) => p.name),
        b.journeyOrigin,
        b.journeyDestination,
        formatDate(b.createdAt),
        b.contactEmail,
        b.contactPhone,
        b.paymentMode,
        paymentModeLabel(b.paymentMode),
        statusOf(b.status).label,
        (b.ticketNumbers || []).join(" "),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [bookings, search, statusFilter, bookDateFilter, selectedMonth, selectedYear]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  // Cancelling the last row of the last page can leave `page` past the end.
  const currentPage = Math.min(page, totalPages);
  const firstIndex = (currentPage - 1) * perPage;
  const displayed = filtered.slice(firstIndex, firstIndex + perPage);

  // Snap back to page 1 when filters change so we don't land on a blank
  // page after a search narrows the result set.
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, bookDateFilter, selectedMonth, selectedYear, perPage]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    statusFilter !== "ALL" ||
    Boolean(bookDateFilter) ||
    Boolean(selectedMonth) ||
    Boolean(selectedYear);

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setBookDateFilter("");
    setSelectedMonth("");
    setSelectedYear("");
  };

  const openCancel = (booking) => {
    setCancelTarget(booking);
    setCancelReason("");
  };

  const submitCancel = async () => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    try {
      const res = await axiosInstance.post("/api/amadeus/cancelBooking", {
        pnrRecordLocator: cancelTarget.pnrRecordLocator,
        cancellationReason: cancelReason?.trim() || null,
        cancelledBy: userId || "AGENT",
      });
      const data = res?.data || {};
      if (data.success) {
        // The message also says whether the agent's credit was returned.
        toast.success(data.message || "Booking cancelled", { duration: 6000 });
        setCancelTarget(null);
        fetchBookings({ silent: true });
      } else {
        toast.error(data.message || "Cancellation rejected by Amadeus");
      }
    } catch (err) {
      toast.error(
        err?.response?.data?.message ||
          err?.message ||
          "Cancellation failed — please try again",
      );
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="min-vh-100 bg-light d-flex flex-column hbl-modern">
      <TopBar />
      <div className="d-flex flex-grow-1">
        <Sidebar />
        <main
          className="flex-grow-1 p-3"
          style={{ width: "100%", overflow: "hidden" }}
        >
          <Container fluid className="px-0">
            {/* Back to the signed-in user's dashboard (left) | page actions (right) */}
            <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
              <Button
                variant="outline-secondary"
                onClick={() =>
                  DashboardRedirections(
                    (getCurrentActiveRole() || "").trim().toUpperCase(),
                    navigate,
                  )
                }
                className="d-inline-flex align-items-center gap-2 rounded-pill px-3 py-2"
              >
                <FaArrowLeft />
                Back
              </Button>
              <div className="d-flex flex-wrap gap-2">
                <Button
                  variant="outline-secondary"
                  onClick={() => fetchBookings({ silent: true })}
                  disabled={loading || refreshing}
                  className="d-inline-flex align-items-center gap-2 px-3 py-2"
                >
                  {refreshing ? (
                    <Spinner animation="border" size="sm" />
                  ) : (
                    <FaSyncAlt />
                  )}
                  Refresh
                </Button>
                <Button
                  variant="primary"
                  onClick={() => navigate("/new-booking/flight")}
                  className="px-3 py-2 text-white"
                >
                  New Flight Booking
                </Button>
              </div>
            </div>

            {/* Header: Title + Search (left) | Time Period (right) */}
            <div className="d-flex justify-content-between align-items-end mb-3 hbl-header">
              <div className="hbl-header-left">
                <h3 className="fw-bold text-dark mb-2">Flight Bookings</h3>
                <InputGroup
                  className="hbl-search"
                  style={{ height: "40px", width: "300px" }}
                >
                  <InputGroup.Text>
                    <FaSearch />
                  </InputGroup.Text>
                  <Form.Control
                    type="text"
                    placeholder="Search here..."
                    aria-label="Search by PNR, passenger, route or ticket"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </InputGroup>
              </div>
              <Card
                className="shadow-sm border-0 hbl-timecard"
                style={{ borderRadius: "8px", minWidth: "260px" }}
              >
                <Card.Body className="p-3">
                  <h6 {...FILTER_TITLE}>Time Period</h6>
                  <Row className="g-2">
                    <Col xs={6}>
                      <Form.Select
                        value={selectedMonth}
                        onChange={(e) => setSelectedMonth(e.target.value)}
                        className="form-control"
                        size="sm"
                        aria-label="Booking month"
                        style={{ height: "45px" }}
                      >
                        <option value="">Month</option>
                        {MONTHS.map((month, index) => (
                          <option key={month} value={index + 1}>
                            {month}
                          </option>
                        ))}
                      </Form.Select>
                    </Col>
                    <Col xs={6}>
                      <Form.Select
                        value={selectedYear}
                        onChange={(e) => setSelectedYear(e.target.value)}
                        className="form-control"
                        size="sm"
                        aria-label="Booking year"
                        style={{ height: "45px" }}
                      >
                        <option value="">Year</option>
                        {YEARS.map((year) => (
                          <option key={year} value={year}>
                            {year}
                          </option>
                        ))}
                      </Form.Select>
                    </Col>
                  </Row>
                </Card.Body>
              </Card>
            </div>

            {/* Filters */}
            <Row className="mb-2 g-1">
              <Col xs={12}>
                <Card
                  className="shadow-sm border-0 w-100"
                  style={{ borderRadius: "8px" }}
                >
                  <Card.Body className="p-3">
                    <Row className="g-2 align-items-end">
                      <Col xs={12} md={6} lg={4} xl={3}>
                        <h6 {...FILTER_TITLE}>Booking Status</h6>
                        <Form.Select
                          value={statusFilter}
                          onChange={(e) => setStatusFilter(e.target.value)}
                          size="sm"
                          aria-label="Booking status filter"
                          style={{ height: "46px" }}
                        >
                          <option value="ALL">All</option>
                          {Object.entries(STATUS).map(([value, { label }]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </Form.Select>
                      </Col>
                      <Col xs={12} md={6} lg={4} xl={3}>
                        <h6 {...FILTER_TITLE}>Book Date</h6>
                        <div className="d-flex gap-2">
                          <Form.Control
                            type="date"
                            value={bookDateFilter}
                            onChange={(e) => setBookDateFilter(e.target.value)}
                            size="sm"
                            aria-label="Book date filter"
                            style={{ height: "46px" }}
                          />
                          <Button
                            variant="outline-secondary"
                            size="sm"
                            onClick={clearFilters}
                            disabled={!hasActiveFilters}
                            aria-label="Clear all filters"
                            style={{
                              fontSize: "0.85rem",
                              height: "46px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Clear
                          </Button>
                        </div>
                      </Col>
                    </Row>
                  </Card.Body>
                </Card>
              </Col>
            </Row>

            {/* Table */}
            <Card
              className="shadow-sm border-0"
              style={{ borderRadius: "8px", overflow: "hidden", width: "100%" }}
            >
              <Card.Body className="p-0" style={{ width: "100%" }}>
                {loading ? (
                  <div className="text-center p-5">
                    <Spinner animation="border" variant="primary" />
                    <p className="mt-2 text-muted">Loading bookings...</p>
                  </div>
                ) : (
                  <div
                    className="thin-scrollbar"
                    style={{ overflowX: "auto", width: "100%" }}
                  >
                    <Table
                      hover
                      size="sm"
                      className="mb-0 align-middle table-bordered hbl-table"
                      style={{
                        width: "100%",
                        borderCollapse: "separate",
                        borderSpacing: 0,
                      }}
                    >
                      <thead>
                        <tr>
                          <th className="text-center" style={{ ...HEAD_CELL, width: "40px" }}>
                            S.N
                          </th>
                          <th style={{ ...HEAD_CELL, width: "150px" }}>Passenger</th>
                          <th style={{ ...HEAD_CELL, width: "95px" }}>PNR</th>
                          <th className="text-center" style={{ ...HEAD_CELL, width: "90px" }}>
                            Book Date
                          </th>
                          <th style={{ ...HEAD_CELL, width: "160px" }}>Booking Details</th>
                          <th className="text-center" style={{ ...HEAD_CELL, width: "75px" }}>
                            Tickets
                          </th>
                          <th className="text-end" style={{ ...HEAD_CELL, width: "110px" }}>
                            Amount
                          </th>
                          <th className="text-center" style={{ ...HEAD_CELL, width: "110px" }}>
                            Payment Mode
                          </th>
                          <th className="text-center" style={{ ...HEAD_CELL, width: "115px" }}>
                            Payment Status
                          </th>
                          <th className="text-center" style={{ ...HEAD_CELL, width: "110px" }}>
                            Status
                          </th>
                          <th className="text-center" style={{ ...HEAD_CELL, width: "90px" }}>
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayed.length === 0 ? (
                          <tr>
                            <td colSpan={11} className="text-center py-5 text-muted">
                              <FaInbox
                                style={{
                                  fontSize: "2.5rem",
                                  marginBottom: "10px",
                                  color: "#adb5bd",
                                }}
                              />
                              <p className="mt-2 mb-0 fs-5">No bookings found.</p>
                              {hasActiveFilters && (
                                <p className="mb-0 small">
                                  Try clearing the search or filters.
                                </p>
                              )}
                            </td>
                          </tr>
                        ) : (
                          displayed.map((b, i) => (
                            <tr key={b.bookingId}>
                              <td className="text-muted fw-semibold" style={CENTER_CELL}>
                                {firstIndex + i + 1}
                              </td>
                              <td style={CELL}>
                                <div
                                  className="d-flex align-items-center flex-wrap"
                                  style={{ gap: "0.4rem" }}
                                >
                                  <span
                                    className="d-inline-flex align-items-center"
                                    style={{ gap: "0.3rem" }}
                                  >
                                    <FaUser
                                      className="text-muted flex-shrink-0"
                                      style={{ fontSize: "0.78rem" }}
                                    />
                                    <span className="fw-medium text-dark">
                                      {b.primaryPassengerName || "-"}
                                    </span>
                                  </span>
                                  {b.passengerCount > 1 && (
                                    <Badge
                                      as="button"
                                      type="button"
                                      bg="light"
                                      text="primary"
                                      title="View all passengers"
                                      onClick={() => setPassengersTarget(b)}
                                      style={{ border: "1px solid #cfe2ff" }}
                                    >
                                      +{b.passengerCount - 1} more
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td style={CELL}>
                                <span className="fw-bold text-primary text-nowrap">
                                  {b.pnrRecordLocator || "-"}
                                </span>
                                <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                  #{b.bookingId}
                                </div>
                              </td>
                              <td
                                className="text-muted"
                                style={{ ...CENTER_CELL, whiteSpace: "nowrap" }}
                              >
                                {formatDate(b.createdAt)}
                                <div style={{ fontSize: "0.72rem" }}>
                                  {formatTime(b.createdAt)}
                                </div>
                              </td>
                              <td style={CELL}>
                                <div
                                  className="fw-semibold text-dark text-nowrap"
                                  style={{ fontSize: "0.875rem" }}
                                >
                                  <Route booking={b} />
                                </div>
                                <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                  {tripSummary(b)}
                                </div>
                              </td>
                              <td style={CENTER_CELL}>
                                {b.ticketCount > 0 ? (
                                  <span className="fw-semibold text-dark">
                                    {b.ticketCount}
                                  </span>
                                ) : (
                                  <span className="text-muted">-</span>
                                )}
                              </td>
                              <td
                                className="text-end fw-semibold text-dark"
                                style={{ ...CELL, whiteSpace: "nowrap" }}
                              >
                                {formatMoney(b.totalAmount, b.currency)}
                              </td>
                              <td style={CENTER_CELL}>
                                {b.paymentMode ? (
                                  <span className="text-dark">
                                    {paymentModeLabel(b.paymentMode)}
                                  </span>
                                ) : (
                                  <span className="text-muted">-</span>
                                )}
                              </td>
                              <td style={{ ...CENTER_CELL, whiteSpace: "nowrap" }}>
                                <ColoredLabel {...paymentStatusOf(b.paymentStatus)} />
                              </td>
                              <td style={{ ...CENTER_CELL, whiteSpace: "nowrap" }}>
                                <ColoredLabel {...statusOf(b.status)} />
                              </td>
                              <td style={CENTER_CELL}>
                                <div className="d-flex justify-content-center align-items-center gap-3">
                                  <Button
                                    variant="link"
                                    className="p-0 border-0 lh-1"
                                    onClick={() => setDetailTarget(b)}
                                    title="View booking details"
                                    aria-label={`View booking ${b.pnrRecordLocator || b.bookingId}`}
                                  >
                                    <FaEye style={{ fontSize: "18px", color: VIEW_BLUE }} />
                                  </Button>
                                  {b.status !== "CANCELLED" && (
                                    <Button
                                      variant="link"
                                      className="p-0 border-0 lh-1"
                                      onClick={() => openCancel(b)}
                                      title="Cancel booking"
                                      aria-label={`Cancel booking ${b.pnrRecordLocator || b.bookingId}`}
                                    >
                                      <FaBan style={{ fontSize: "16px", color: RED }} />
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </Table>
                  </div>
                )}
              </Card.Body>
            </Card>

            {/* Pagination */}
            {!loading && displayed.length > 0 && (
              <Card
                className="shadow-sm border-0 mt-3"
                style={{ borderRadius: "8px" }}
              >
                <Card.Body className="py-3">
                  <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 hbl-pagination-bar">
                    <div className="text-muted" style={{ fontSize: "0.875rem" }}>
                      Showing{" "}
                      <span className="fw-semibold text-dark">{firstIndex + 1}</span>{" "}
                      to{" "}
                      <span className="fw-semibold text-dark">
                        {firstIndex + displayed.length}
                      </span>{" "}
                      of{" "}
                      <span className="fw-semibold text-dark">{filtered.length}</span>{" "}
                      entries
                    </div>
                    <div className="d-flex align-items-center gap-2">
                      <span className="text-muted" style={{ fontSize: "0.8rem" }}>
                        Rows per page
                      </span>
                      <Form.Select
                        size="sm"
                        value={perPage}
                        onChange={(e) => setPerPage(Number(e.target.value))}
                        aria-label="Rows per page"
                        style={{ width: "auto" }}
                      >
                        {PER_PAGE_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </Form.Select>
                    </div>
                    <Pagination className="mb-0 pagination-modern">
                      <Pagination.Prev
                        disabled={currentPage === 1}
                        onClick={() => setPage(currentPage - 1)}
                      />
                      {getPaginationItems(totalPages, currentPage).map((n) =>
                        typeof n === "number" ? (
                          <Pagination.Item
                            key={n}
                            active={n === currentPage}
                            onClick={() => setPage(n)}
                          >
                            {n}
                          </Pagination.Item>
                        ) : (
                          <Pagination.Ellipsis key={n} disabled />
                        ),
                      )}
                      <Pagination.Next
                        disabled={currentPage >= totalPages}
                        onClick={() => setPage(currentPage + 1)}
                      />
                    </Pagination>
                  </div>
                </Card.Body>
              </Card>
            )}

            {/* Passengers — everyone on a single booking */}
            <Modal
              show={!!passengersTarget}
              onHide={() => setPassengersTarget(null)}
              centered
              size="sm"
            >
              <Modal.Header closeButton style={{ borderBottom: "2px solid #e9ecef" }}>
                <Modal.Title
                  className="fw-bold d-flex align-items-center"
                  style={{ fontSize: "1rem" }}
                >
                  <FaUsers className="me-2 text-primary" />
                  <span>Passengers ({passengersTarget?.passengerCount || 0})</span>
                </Modal.Title>
              </Modal.Header>
              <Modal.Body>
                <div className="text-muted mb-2" style={{ fontSize: "0.78rem" }}>
                  PNR:{" "}
                  <span className="fw-semibold text-primary">
                    {passengersTarget?.pnrRecordLocator || "-"}
                  </span>
                </div>
                <ul className="list-unstyled mb-0">
                  {passengersOf(passengersTarget).map((p, idx) => (
                    <li
                      key={idx}
                      className="d-flex align-items-center py-2"
                      style={{ gap: "0.5rem", borderBottom: "1px solid #f1f3f5" }}
                    >
                      <FaUser className="text-muted flex-shrink-0" />
                      <span className="fw-medium text-dark">{p.name || "-"}</span>
                      <span className="text-muted small">({p.type || "ADT"})</span>
                    </li>
                  ))}
                </ul>
              </Modal.Body>
            </Modal>

            {/* Booking details */}
            <Modal
              show={!!detailTarget}
              onHide={() => setDetailTarget(null)}
              size="lg"
              centered
            >
              <Modal.Header closeButton style={MODAL_HEADER}>
                <Modal.Title className="fw-bold d-flex align-items-center">
                  <FaEye className="me-2 text-primary" />
                  <span>Booking Details</span>
                </Modal.Title>
              </Modal.Header>
              <Modal.Body style={{ padding: "1.5rem" }}>
                {detailTarget && <BookingDetail booking={detailTarget} />}
              </Modal.Body>
              <Modal.Footer style={MODAL_FOOTER}>
                <Button variant="secondary" onClick={() => setDetailTarget(null)}>
                  Close
                </Button>
              </Modal.Footer>
            </Modal>

            {/* Cancel booking */}
            <Modal
              show={!!cancelTarget}
              onHide={() => !cancelBusy && setCancelTarget(null)}
              centered
              backdrop="static"
              keyboard={false}
            >
              <Modal.Header closeButton={!cancelBusy} style={MODAL_HEADER}>
                <Modal.Title className="fw-bold d-flex align-items-center">
                  <FaExclamationCircle className="me-2 text-danger" />
                  <span>Cancel Booking</span>
                </Modal.Title>
              </Modal.Header>
              <Modal.Body style={{ padding: "1.5rem" }}>
                <div className="text-center">
                  <p className="fs-5 mb-3">
                    Are you sure you want to cancel this booking?
                  </p>
                  {cancelTarget && (
                    <div className="text-muted small mb-3">
                      <div>
                        <strong>PNR:</strong> {cancelTarget.pnrRecordLocator || "N/A"}
                      </div>
                      <div>
                        <strong>Passenger:</strong>{" "}
                        {cancelTarget.primaryPassengerName || "N/A"}
                      </div>
                      <div>
                        <strong>Route:</strong> <Route booking={cancelTarget} />
                      </div>
                    </div>
                  )}
                  <p className="small text-danger mb-3">
                    This voids any issued tickets and removes the itinerary from
                    Amadeus. This cannot be undone.
                  </p>
                  <Form.Group controlId="flightCancellationReason">
                    <Form.Label className="fw-semibold">
                      Cancellation Reason{" "}
                      <span className="text-muted">(optional)</span>
                    </Form.Label>
                    <Form.Control
                      as="textarea"
                      rows={3}
                      placeholder="Add a reason for cancellation (optional)"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      disabled={cancelBusy}
                    />
                  </Form.Group>
                </div>
              </Modal.Body>
              <Modal.Footer style={MODAL_FOOTER}>
                <Button
                  variant="secondary"
                  onClick={() => setCancelTarget(null)}
                  disabled={cancelBusy}
                >
                  No
                </Button>
                <Button variant="danger" onClick={submitCancel} disabled={cancelBusy}>
                  {cancelBusy ? (
                    <>
                      <Spinner animation="border" size="sm" className="me-2" />
                      Cancelling...
                    </>
                  ) : (
                    "Yes, Cancel"
                  )}
                </Button>
              </Modal.Footer>
            </Modal>
          </Container>
        </main>
      </div>
    </div>
  );
};

// ── Helpers ────────────────────────────────────────────────────────────

const isoDay = (iso) => String(iso || "").split("T")[0];

const toDate = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

const two = (n) => String(n).padStart(2, "0");

const formatDate = (iso) => {
  const d = toDate(iso);
  return d ? `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}` : "-";
};

const formatTime = (iso) => {
  const d = toDate(iso);
  return d ? `${two(d.getHours())}:${two(d.getMinutes())}` : "";
};

const formatDateTime = (iso) => `${formatDate(iso)} ${formatTime(iso)}`.trim();

const formatMoney = (amount, currency) => {
  if (amount == null) return "-";
  const num = Number(amount);
  if (!Number.isFinite(num)) return "-";
  return `${currency || ""} ${num.toFixed(2)}`.trim();
};

const paymentModeLabel = (mode) => PAYMENT_MODES[mode] || mode;

const statusOf = (status) =>
  STATUS[status] || { label: status || "-", color: GREY, bg: "secondary" };

const paymentStatusOf = (status) =>
  PAYMENT_STATUS[status] || { label: status || "-", color: GREY };

const tripSummary = ({ tripType, segmentCount }) =>
  [
    TRIP_LABELS[tripType] || tripType,
    segmentCount > 0 && `${segmentCount} flight${segmentCount > 1 ? "s" : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");

const passengersOf = (booking) => {
  if (booking?.passengers?.length > 0) return booking.passengers;
  return booking?.primaryPassengerName
    ? [{ name: booking.primaryPassengerName }]
    : [];
};

const Route = ({ booking }) => (
  <>
    {booking.journeyOrigin || "-"}
    <span className="mx-1 text-muted">→</span>
    {booking.journeyDestination || "-"}
  </>
);

const ColoredLabel = ({ label, color }) => (
  <span style={{ color, fontSize: "0.82rem", fontWeight: 600 }}>{label}</span>
);

const DetailCard = ({ title, children }) => (
  <Card className="mb-3 border-0 shadow-sm">
    <Card.Header
      className="bg-light border-bottom fw-semibold"
      style={{ fontSize: "0.9rem", padding: "0.75rem 1rem" }}
    >
      {title}
    </Card.Header>
    <Card.Body>{children}</Card.Body>
  </Card>
);

const Field = ({ label, children }) => (
  <div className="mb-3">
    <div className="text-muted small mb-1">{label}</div>
    <div>{children}</div>
  </div>
);

// Placeholder detail view. When the /retrievePnr endpoint gets a UI, this
// can pop into that flow instead — for now, everything we already know
// about the booking is on the list item.
const BookingDetail = ({ booking }) => {
  const status = statusOf(booking.status);
  const passengers = passengersOf(booking);
  return (
    <div>
      <div className="mb-4 p-3 bg-light rounded border">
        <Row className="align-items-center">
          <Col md={8}>
            <div className="d-flex align-items-center gap-3 mb-2">
              <h5 className="mb-0 fw-bold text-dark">
                {booking.pnrRecordLocator || "N/A"}
              </h5>
              <Badge
                bg={status.bg}
                style={{ fontSize: "0.75rem", padding: "0.4rem 0.8rem" }}
              >
                {status.label.toUpperCase()}
              </Badge>
            </div>
            <div className="text-muted small">
              <strong>Booking ID:</strong> {booking.bookingId || "-"}
            </div>
          </Col>
          <Col md={4} className="text-md-end text-muted small">
            <strong>Booking Date:</strong>
            <div>{formatDateTime(booking.createdAt)}</div>
            {booking.cancelledAt && (
              <div className="mt-2">
                <strong>Cancelled On:</strong>
                <div>{formatDateTime(booking.cancelledAt)}</div>
              </div>
            )}
          </Col>
        </Row>
      </div>

      <Row>
        <Col md={7}>
          <DetailCard title="Passenger Information">
            {passengers.map((p, i) => (
              <div key={i} className="mb-3">
                <div className="fw-semibold">
                  {p.name || "-"}{" "}
                  <span className="text-muted small">({p.type || "ADT"})</span>
                </div>
                {booking.passengers?.length > 0 && (
                  <div className="text-muted small">
                    {p.passport
                      ? `Passport ${p.passport}, expires ${p.passportExpiry || "-"}`
                      : "No passport on this booking"}
                    {p.nationality && `, nationality ${p.nationality}`}
                    {p.frequentFlyer && `, frequent flyer ${p.frequentFlyer}`}
                  </div>
                )}
              </div>
            ))}
            <Row>
              <Col md={6}>
                <Field label="Email">
                  <span className="text-break">{booking.contactEmail || "-"}</span>
                </Field>
              </Col>
              <Col md={6}>
                <Field label="Mobile Number">{booking.contactPhone || "-"}</Field>
              </Col>
            </Row>
            {(booking.customerCompany || booking.customerTaxId) && (
              <Field label="Bill To">
                {[
                  booking.customerCompany,
                  booking.customerTaxId && `Tax ID ${booking.customerTaxId}`,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </Field>
            )}
          </DetailCard>
        </Col>

        <Col md={5}>
          <DetailCard title="Pricing Summary">
            <div className="d-flex justify-content-between gap-3 mb-2">
              <span className="text-muted text-nowrap">Payment Mode</span>
              <span className="fw-semibold text-end">
                {paymentModeLabel(booking.paymentMode) || "-"}
              </span>
            </div>
            <div className="d-flex justify-content-between gap-3">
              <span className="text-muted text-nowrap">Payment Status</span>
              <ColoredLabel {...paymentStatusOf(booking.paymentStatus)} />
            </div>
            <hr className="my-3" />
            <div className="d-flex justify-content-between align-items-center flex-wrap p-3 bg-light rounded">
              <span className="fw-bold">Total Amount</span>
              <span className="text-success fw-bold fs-5">
                {formatMoney(booking.totalAmount, booking.currency)}
              </span>
            </div>
          </DetailCard>
        </Col>
      </Row>

      <DetailCard title="Flight Details">
        <Row>
          <Col md={6}>
            <Field label="Route">
              <span className="fw-semibold">
                <Route booking={booking} />
              </span>
              <div className="text-muted small">{tripSummary(booking)}</div>
            </Field>
          </Col>
          <Col md={6}>
            <Field label="Tickets">
              {booking.ticketNumbers?.length > 0
                ? booking.ticketNumbers.map((t) => <div key={t}>{t}</div>)
                : "-"}
            </Field>
          </Col>
        </Row>
        {booking.warnings && (
          <Field label="Warnings">
            <span className="small text-warning">
              {booking.warnings.replace(/\|/g, " · ")}
            </span>
          </Field>
        )}
      </DetailCard>

      {booking.bookingId && (
        <DetailCard title="Seats, Meals and Extras">
          <FlightBookingExtras bookingId={booking.bookingId} formatMoney={formatMoney} />
        </DetailCard>
      )}
    </div>
  );
};

export default FlightBookingList;
