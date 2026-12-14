import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Card,
  Button,
  Table,
  Form,
  Row,
  Col,
  Badge,
  Spinner,
  Modal,
  Alert,
  Pagination,
} from "react-bootstrap";
import axiosInstance from "../../components/AxiosInstance";
import { toast } from "react-hot-toast";
import Swal from "sweetalert2";
import { FaSyncAlt, FaFilter, FaUndo } from "react-icons/fa";
import { escapeHtml } from "../../utils/safeHtml";
import { getCurrentActiveRole } from "../../utils/authSession";

/**
 * Finance → Refund Review → "Cancellation Charges" button (next to
 * "Resolved"). RefundReview.jsx shows this panel under its own header; it
 * is no longer a page or a menu entry of its own.
 *
 * Change the cancellation charge of a cancelled hotel booking (in-house or any
 * supplier) after Finance agreed a refund with the hotel or supplier — also for
 * a 100% or partly non-refundable booking.
 *
 * Example: a 1,000.00 non-refundable booking was cancelled and kept 1,000.00.
 * The hotel agrees to refund 700.00 → enter a new charge of 300.00. 700.00 goes
 * back to the agent's credit and the Ledger gets one "Cancellation charge
 * lowered" line. If the hotel later waives 100.00 more, a new charge of 200.00
 * adds 100.00 more (another line). The cancellation's own Ledger line is never
 * changed. A booking paid by card (CC Avenue) moves no credit: the page says
 * how much to refund to the card on CC Avenue.
 *
 * Staff can look; only an admin can save (the backend enforces both).
 *
 * Backend:
 *   GET  /api/finance/cancellation-charges?search&source&adjusted&from&to&page&size
 *   GET  /api/finance/cancellation-charges/{bookingId}
 *   POST /api/finance/cancellation-charges/{bookingId}/preview  { mode, amount, expectedCurrentCharge }
 *   POST /api/finance/cancellation-charges/{bookingId}/adjust   { mode, amount, expectedCurrentCharge, remarks }
 */

const API = "/api/finance/cancellation-charges";
const PAGE_SIZE = 20;
const MAX_REMARKS = 500;
const SAVE_ROLES = ["admin", "super_admin", "great_admin"];

const BLANK_FILTERS = {
  search: "",
  source: "",
  adjusted: "",
  from: "",
  to: "",
};

const NO_FIELD_ERROR = { field: "", message: "" };

const hasValue = (v) => v !== null && v !== undefined && v !== "";

const money = (v) => {
  if (!hasValue(v)) return "—";
  const n = Number(v);
  if (Number.isNaN(n)) return "—";
  return n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

const percent = (v) => (hasValue(v) ? `${Number(v).toFixed(2)}%` : "—");

const formatDateTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
};

const providerLabel = (provider, inhouse) =>
  inhouse ? "In-house" : provider || "Supplier";

const channelLabel = (detail) => {
  if (!detail) return "—";
  if (detail.paymentChannel === "CREDIT") return "Agent credit";
  if (detail.paymentChannel === "CARD") {
    return `Card via CC Avenue${
      detail.paymentOrderId ? ` (order ${detail.paymentOrderId})` : ""
    }`;
  }
  return "No payment found";
};

const errorMessage = (e, fallback) =>
  e?.response?.data?.message || fallback;

// What moved for one saved change, in plain words.
const movedLabel = (row) => {
  const amt = Number(row.adjustmentAmount) || 0;
  if (row.paymentChannel === "CARD") {
    return `Refund ${money(row.cardRefundDue)} to the card${
      row.paymentOrderId ? ` (order ${row.paymentOrderId})` : ""
    }`;
  }
  if (amt < 0) return `${money(Math.abs(amt))} taken from credit`;
  // The credit limit can stop part of a refund reaching the balance; the
  // Ledger line holds what actually arrived.
  const reached = row.ledgerRecorded ? Number(row.ledgerAmount) || 0 : 0;
  return reached + 0.004 < amt
    ? `${money(amt)} refunded; ${money(reached)} reached the balance (credit limit)`
    : `${money(amt)} back to credit`;
};

export default function CancellationCharges() {
  const canSave = SAVE_ROLES.includes(
    (getCurrentActiveRole() || "").toLowerCase()
  );

  // ── list ──────────────────────────────────────────────────────────
  const [draft, setDraft] = useState(BLANK_FILTERS);
  const [filters, setFilters] = useState(BLANK_FILTERS);
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ items: [], totalElements: 0, totalPages: 0 });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  // ── one booking ───────────────────────────────────────────────────
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  // ── the change ────────────────────────────────────────────────────
  const [mode, setMode] = useState("CHARGE");
  const [amount, setAmount] = useState("");
  const [remarks, setRemarks] = useState("");
  const [formError, setFormError] = useState("");
  // The mandatory field left empty or wrong ("amount" / "remarks"): red box
  // and its message under it.
  const [fieldError, setFieldError] = useState(NO_FIELD_ERROR);
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (which, pageNo) => {
    setLoading(true);
    setLoadError("");
    try {
      const params = { page: pageNo, size: PAGE_SIZE };
      if (which.search.trim()) params.search = which.search.trim();
      if (which.source) params.source = which.source;
      if (which.adjusted) params.adjusted = which.adjusted;
      if (which.from) params.from = which.from;
      if (which.to) params.to = which.to;
      const res = await axiosInstance.get(API, { params });
      const body = res?.data || {};
      setData({
        items: Array.isArray(body.items) ? body.items : [],
        totalElements: Number(body.totalElements) || 0,
        totalPages: Number(body.totalPages) || 0,
      });
    } catch (e) {
      setLoadError(errorMessage(e, "Could not load cancelled bookings."));
      setData({ items: [], totalElements: 0, totalPages: 0 });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(filters, page);
  }, [filters, page, load]);

  const applyFilters = () => {
    setPage(0);
    setFilters({ ...draft });
  };

  const resetFilters = () => {
    setDraft(BLANK_FILTERS);
    setPage(0);
    setFilters(BLANK_FILTERS);
  };

  const resetForm = () => {
    setMode("CHARGE");
    setAmount("");
    setRemarks("");
    setFormError("");
    setFieldError(NO_FIELD_ERROR);
    setPreview(null);
  };

  const loadDetail = useCallback(async (bookingId) => {
    setDetailLoading(true);
    setDetailError("");
    try {
      const res = await axiosInstance.get(`${API}/${bookingId}`);
      setDetail(res?.data || null);
    } catch (e) {
      setDetail(null);
      setDetailError(errorMessage(e, "Could not load this booking."));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const openBooking = (bookingId) => {
    setOpenId(bookingId);
    setDetail(null);
    resetForm();
    loadDetail(bookingId);
  };

  const closeBooking = () => {
    if (saving) return;
    setOpenId(null);
    setDetail(null);
    resetForm();
  };

  // Any edit invalidates the figures shown, so they always match the input.
  const clearFieldError = (field) =>
    setFieldError((f) => (f.field === field ? NO_FIELD_ERROR : f));
  const onAmountChange = (v) => {
    setAmount(v);
    setPreview(null);
    setFormError("");
    clearFieldError("amount");
  };
  const onModeChange = (m) => {
    setMode(m);
    setPreview(null);
    setFormError("");
    clearFieldError("amount");
  };
  const onRemarksChange = (v) => {
    setRemarks(v);
    clearFieldError("remarks");
  };

  // null when fine, else { field, message } for the field to mark in red.
  const validate = (needRemarks) => {
    const raw = String(amount ?? "").trim();
    const total = Number(detail?.bookingAmount) || 0;
    const amountError = (message) => ({ field: "amount", message });
    if (!raw) {
      return amountError(
        mode === "REFUND"
          ? "Enter the new refund amount."
          : "Enter the new cancellation charge."
      );
    }
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
      return amountError("Enter a number with at most 2 decimal places.");
    }
    if (Number(raw) > total + 0.000001) {
      return amountError(
        `${
          mode === "REFUND" ? "The refund" : "The cancellation charge"
        } cannot be more than the booking amount (${money(total)}).`
      );
    }
    if (needRemarks) {
      const r = remarks.trim();
      if (!r) {
        return {
          field: "remarks",
          message: "Enter the reason or negotiation remarks for this change.",
        };
      }
      if (r.length > MAX_REMARKS) {
        return {
          field: "remarks",
          message: `Keep the remarks under ${MAX_REMARKS} characters.`,
        };
      }
    }
    return null;
  };

  const requestBody = (withRemarks) => ({
    mode,
    amount: String(amount).trim(),
    expectedCurrentCharge: detail?.currentCharge,
    ...(withRemarks ? { remarks: remarks.trim() } : {}),
  });

  const reviewChange = async () => {
    if (!detail) return;
    const problem = validate(false);
    if (problem) {
      setFormError("");
      setFieldError(problem);
      return;
    }
    setFieldError(NO_FIELD_ERROR);
    setPreviewing(true);
    setFormError("");
    try {
      const res = await axiosInstance.post(
        `${API}/${detail.bookingId}/preview`,
        requestBody(false)
      );
      setPreview(res?.data || null);
    } catch (e) {
      setPreview(null);
      setFormError(errorMessage(e, "Could not work out this change."));
    } finally {
      setPreviewing(false);
    }
  };

  const saveChange = async () => {
    if (!detail || !preview) return;
    const problem = validate(true);
    if (problem) {
      setFormError("");
      setFieldError(problem);
      return;
    }
    setFieldError(NO_FIELD_ERROR);
    const confirm = await Swal.fire({
      title: "Save this change?",
      html:
        `<div style="text-align:left">` +
        `<div>Booking <b>${escapeHtml(detail.bookingCode || detail.bookingId)}</b></div>` +
        `<div>Cancellation charge: ${escapeHtml(money(preview.previousCharge))} → <b>${escapeHtml(
          money(preview.newCharge)
        )}</b></div>` +
        `<div>Refund to the agent: ${escapeHtml(money(preview.previousRefund))} → <b>${escapeHtml(
          money(preview.newRefund)
        )}</b></div>` +
        `<div class="mt-2">${escapeHtml(preview.effect || "")}</div>` +
        `<div class="mt-2 small text-muted">This is recorded in the booking's history with your name and remarks.</div>` +
        `</div>`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Yes, save it",
      cancelButtonText: "Cancel",
      reverseButtons: true,
    });
    if (!confirm.isConfirmed) return;

    setSaving(true);
    setFormError("");
    try {
      const res = await axiosInstance.post(
        `${API}/${detail.bookingId}/adjust`,
        requestBody(true)
      );
      const result = res?.data || {};
      toast.success(
        `Saved. ${result.effect || "The cancellation charge was changed."}`
      );
      if (Array.isArray(result.warnings) && result.warnings.length > 0) {
        Swal.fire({
          title: "Saved — please note",
          html: result.warnings
            .map((w) => `<div style="text-align:left">${escapeHtml(w)}</div>`)
            .join(""),
          icon: "info",
        });
      }
      resetForm();
      loadDetail(detail.bookingId);
      load(filters, page);
    } catch (e) {
      setFormError(errorMessage(e, "The change could not be saved."));
      // The charge changed meanwhile: show the booking as it is now.
      if (e?.response?.status === 409) {
        setPreview(null);
        loadDetail(detail.bookingId);
      }
    } finally {
      setSaving(false);
    }
  };

  const pageNumbers = useMemo(() => {
    const total = data.totalPages;
    if (total <= 1) return [];
    const start = Math.max(0, Math.min(page - 2, total - 5));
    const end = Math.min(total - 1, start + 4);
    const out = [];
    for (let n = start; n <= end; n += 1) out.push(n);
    return out;
  }, [data.totalPages, page]);

  const isCredit = detail?.paymentChannel === "CREDIT";

  return (
    <>
      {/* ── Header + filters ─────────────────────────────────── */}
      <Card className="shadow-sm rounded-xl mb-3">
        <Card.Header className="d-flex justify-content-between align-items-center flex-wrap gap-2">
          <div>
            <span className="fw-semibold">Cancellation Charges</span>
            <span className="text-muted ms-2 small">
              {data.totalElements} cancelled booking
              {data.totalElements === 1 ? "" : "s"}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline-secondary"
            onClick={() => load(filters, page)}
            disabled={loading}
          >
            <FaSyncAlt className="me-1" /> Refresh
          </Button>
        </Card.Header>
        <Card.Body>
          <p className="text-muted small mb-3">
            When a hotel or supplier agrees to refund part of a cancelled
            booking — even a non-refundable one — open the booking here
            and enter the new cancellation charge or the new total refund.
            For a booking paid from the agent's credit, only the difference
            moves: it goes back to the agent's credit and shows on the
            Ledger as <b>Cancellation charge lowered</b> (or is taken from
            the credit as <b>Cancellation charge raised</b>). The original
            cancellation line stays as it was, the booking's invoices bill
            the new charge, and every change is kept in the booking's
            history.
            {!canSave && " Only an admin can save a change."}
          </p>
          <Row className="g-2 align-items-end">
            <Col xs={12} md={4}>
              <Form.Label className="small text-muted mb-1">Search</Form.Label>
              <Form.Control
                size="sm"
                type="text"
                placeholder="Booking code, hotel, agent or supplier reference"
                value={draft.search}
                onChange={(e) => setDraft({ ...draft, search: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && applyFilters()}
              />
            </Col>
            <Col xs={6} md={2}>
              <Form.Label className="small text-muted mb-1">Hotel type</Form.Label>
              <Form.Select
                size="sm"
                value={draft.source}
                onChange={(e) => setDraft({ ...draft, source: e.target.value })}
              >
                <option value="">All</option>
                <option value="INHOUSE">In-house</option>
                <option value="SUPPLIER">Supplier</option>
              </Form.Select>
            </Col>
            <Col xs={6} md={2}>
              <Form.Label className="small text-muted mb-1">Changed here</Form.Label>
              <Form.Select
                size="sm"
                value={draft.adjusted}
                onChange={(e) => setDraft({ ...draft, adjusted: e.target.value })}
              >
                <option value="">All</option>
                <option value="YES">Changed</option>
                <option value="NO">Not changed</option>
              </Form.Select>
            </Col>
            <Col xs={6} md={1}>
              <Form.Label className="small text-muted mb-1">Cancelled from</Form.Label>
              <Form.Control
                size="sm"
                type="date"
                value={draft.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </Col>
            <Col xs={6} md={1}>
              <Form.Label className="small text-muted mb-1">to</Form.Label>
              <Form.Control
                size="sm"
                type="date"
                value={draft.to}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </Col>
            <Col xs={12} md="auto" className="d-flex gap-2">
              <Button size="sm" onClick={applyFilters} disabled={loading}>
                <FaFilter className="me-1" /> Apply
              </Button>
              <Button
                size="sm"
                variant="outline-secondary"
                onClick={resetFilters}
                disabled={loading}
              >
                <FaUndo className="me-1" /> Reset
              </Button>
            </Col>
          </Row>
        </Card.Body>
      </Card>

      {/* ── List ─────────────────────────────────────────────── */}
      <Card className="shadow-sm rounded-xl">
        <Card.Body className="p-0">
          {loadError && (
            <Alert variant="danger" className="m-3">
              {loadError}
            </Alert>
          )}
          <div className="table-responsive">
            <Table hover size="sm" className="align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Booking</th>
                  <th>Hotel</th>
                  <th>Agent</th>
                  <th>Cancelled</th>
                  <th>Policy</th>
                  <th className="text-end">Amount (AED)</th>
                  <th className="text-end">Charge</th>
                  <th className="text-end">Refund</th>
                  <th>Changes</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td colSpan={10} className="text-center py-5">
                      <Spinner animation="border" size="sm" className="me-2" />
                      Loading…
                    </td>
                  </tr>
                )}
                {!loading && data.items.length === 0 && (
                  <tr>
                    <td colSpan={10} className="text-center text-muted py-5">
                      No cancelled bookings for these filters.
                    </td>
                  </tr>
                )}
                {!loading &&
                  data.items.map((row) => (
                    <tr key={row.bookingId}>
                      <td className="text-nowrap fw-semibold">
                        {row.bookingCode || row.bookingId}
                      </td>
                      <td style={{ minWidth: 180 }}>
                        <div>{row.hotelName || "—"}</div>
                        <Badge
                          bg={row.inhouse ? "secondary-subtle" : "info-subtle"}
                          text={row.inhouse ? "secondary" : "info-emphasis"}
                        >
                          {providerLabel(row.provider, row.inhouse)}
                        </Badge>
                      </td>
                      <td>
                        {row.agentName ||
                          (row.agentId ? `Agent ${row.agentId}` : "—")}
                      </td>
                      <td className="text-nowrap small">
                        {formatDateTime(row.cancelledAt)}
                      </td>
                      <td className="text-nowrap small">
                        {row.refundStatus || "—"}
                      </td>
                      <td className="text-end text-nowrap">
                        {money(row.bookingAmount)}
                      </td>
                      <td className="text-end text-nowrap">
                        {money(row.currentCharge)}
                      </td>
                      <td className="text-end text-nowrap">
                        {money(row.currentRefund)}
                      </td>
                      <td>
                        {row.adjustmentCount > 0 ? (
                          <Badge bg="primary" pill>
                            {row.adjustmentCount}
                          </Badge>
                        ) : (
                          <span className="text-muted small">—</span>
                        )}
                      </td>
                      <td className="text-nowrap">
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => openBooking(row.bookingId)}
                        >
                          Open
                        </Button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </Table>
          </div>
        </Card.Body>
        {data.totalPages > 1 && (
          <Card.Footer className="d-flex justify-content-between align-items-center flex-wrap gap-2">
            <span className="text-muted small">
              Page {page + 1} of {data.totalPages}
            </span>
            <Pagination size="sm" className="mb-0">
              <Pagination.Prev
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              />
              {pageNumbers[0] > 0 && <Pagination.Ellipsis disabled />}
              {pageNumbers.map((n) => (
                <Pagination.Item
                  key={n}
                  active={n === page}
                  onClick={() => setPage(n)}
                >
                  {n + 1}
                </Pagination.Item>
              ))}
              {pageNumbers[pageNumbers.length - 1] < data.totalPages - 1 && (
                <Pagination.Ellipsis disabled />
              )}
              <Pagination.Next
                disabled={page >= data.totalPages - 1}
                onClick={() =>
                  setPage((p) => Math.min(data.totalPages - 1, p + 1))
                }
              />
            </Pagination>
          </Card.Footer>
        )}
      </Card>

      {/* ── One booking ────────────────────────────────────────── */}
      <Modal
        show={openId !== null}
        onHide={closeBooking}
        size="xl"
        scrollable
        backdrop={saving ? "static" : true}
      >
        <Modal.Header closeButton={!saving}>
          <Modal.Title className="fs-6">
            Cancellation charge — {detail?.bookingCode || openId}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {detailLoading && (
            <div className="text-center py-5">
              <Spinner animation="border" size="sm" className="me-2" />
              Loading…
            </div>
          )}
          {detailError && <Alert variant="danger">{detailError}</Alert>}

          {detail && !detailLoading && (
            <>
              {/* Booking */}
              <Row className="g-3 mb-3 small">
                <Col md={6}>
                  <Table size="sm" borderless className="mb-0">
                    <tbody>
                      <tr>
                        <td className="text-muted" style={{ width: "40%" }}>Hotel</td>
                        <td className="fw-semibold">{detail.hotelName || "—"}</td>
                      </tr>
                      <tr>
                        <td className="text-muted">Hotel type</td>
                        <td>
                          {detail.inhouse
                            ? "In-house"
                            : `Supplier — ${detail.provider || "unknown"}`}
                          {detail.lastMinute ? " · Last minute" : ""}
                        </td>
                      </tr>
                      {!detail.inhouse && (
                        <tr>
                          <td className="text-muted">Supplier reference</td>
                          <td>{detail.supplierReference || "—"}</td>
                        </tr>
                      )}
                      <tr>
                        <td className="text-muted">Confirmation no.</td>
                        <td>{detail.referenceNumber || "—"}</td>
                      </tr>
                      <tr>
                        <td className="text-muted">Agent</td>
                        <td>
                          {detail.agentName ||
                            (detail.agentId ? `Agent ${detail.agentId}` : "—")}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-muted">Stay</td>
                        <td>
                          {formatDate(detail.checkInDate)} →{" "}
                          {formatDate(detail.checkOutDate)}
                          {hasValue(detail.nights) ? ` (${detail.nights} nights)` : ""}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-muted">Paid with</td>
                        <td>{channelLabel(detail)}</td>
                      </tr>
                    </tbody>
                  </Table>
                </Col>
                <Col md={6}>
                  <Table size="sm" borderless className="mb-0">
                    <tbody>
                      <tr>
                        <td className="text-muted" style={{ width: "40%" }}>Booked on</td>
                        <td>{formatDateTime(detail.bookingDate)}</td>
                      </tr>
                      <tr>
                        <td className="text-muted">Cancelled on</td>
                        <td>
                          {formatDateTime(detail.cancelledAt)}
                          {detail.cancelledBy ? ` by ${detail.cancelledBy}` : ""}
                        </td>
                      </tr>
                      {detail.cancelledFromStatus && (
                        <tr>
                          <td className="text-muted">Status before cancel</td>
                          <td>{detail.cancelledFromStatus}</td>
                        </tr>
                      )}
                      {detail.cancellationReason && (
                        <tr>
                          <td className="text-muted">Cancellation reason</td>
                          <td>{detail.cancellationReason}</td>
                        </tr>
                      )}
                      <tr>
                        <td className="text-muted">Refund policy</td>
                        <td>
                          {detail.refundStatus || "—"}
                          {detail.deadlineDate
                            ? ` · free cancellation until ${formatDate(detail.deadlineDate)}`
                            : ""}
                        </td>
                      </tr>
                    </tbody>
                  </Table>
                  {Array.isArray(detail.cancellationPolicy) &&
                    detail.cancellationPolicy.length > 0 && (
                      <div className="mt-1">
                        <div className="text-muted">Cancellation policy</div>
                        <ul className="mb-0 ps-3">
                          {detail.cancellationPolicy.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                </Col>
              </Row>

              {/* Figures */}
              <Card className="mb-3">
                <Card.Body className="p-0">
                  <Table size="sm" className="mb-0 align-middle">
                    <thead className="table-light">
                      <tr>
                        <th>Booking amount (AED): {money(detail.bookingAmount)}</th>
                        <th className="text-end">Cancellation charge</th>
                        <th className="text-end">% of booking</th>
                        <th className="text-end">Refund to the agent</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="text-muted">
                          Original
                          <div className="small">
                            what the booking kept before any change here
                          </div>
                        </td>
                        <td className="text-end">{money(detail.originalCharge)}</td>
                        <td className="text-end">{percent(detail.originalChargePercent)}</td>
                        <td className="text-end">{money(detail.originalRefund)}</td>
                      </tr>
                      <tr className="fw-semibold">
                        <td>Now</td>
                        <td className="text-end">{money(detail.currentCharge)}</td>
                        <td className="text-end">{percent(detail.currentChargePercent)}</td>
                        <td className="text-end">{money(detail.currentRefund)}</td>
                      </tr>
                    </tbody>
                  </Table>
                </Card.Body>
                {isCredit && (
                  <Card.Footer className="small text-muted">
                    This booking still holds {money(detail.creditHeld)} of the
                    agent's credit — the most that can be refunded now.
                    {detail.creditHeldSource === "LEDGER" &&
                      " (Older booking: worked out from its Ledger lines.)"}
                  </Card.Footer>
                )}
                {detail.paymentChannel === "CARD" && (
                  <Card.Footer className="small text-muted">
                    Paid by card {money(detail.cardPaid)}; refunded to the card
                    so far {money(detail.cardRefunded)}. A change asks only for
                    the rest.
                  </Card.Footer>
                )}
              </Card>

              {detail.blockedReason && (
                <Alert variant="warning" className="small">
                  {detail.blockedReason}
                </Alert>
              )}
              {!detail.blockedReason && !canSave && (
                <Alert variant="info" className="small">
                  Only an admin can change a cancellation charge. You can
                  review the figures and the history here.
                </Alert>
              )}

              {/* Change */}
              {canSave && detail.canAdjust && (
                <Card className="mb-3">
                  <Card.Header className="small fw-semibold">
                    Enter the agreed figure
                  </Card.Header>
                  <Card.Body>
                    <Row className="g-3">
                      <Col md={5}>
                        <Form.Check
                          type="radio"
                          id="cc-mode-charge"
                          name="cc-mode"
                          label="New cancellation charge"
                          checked={mode === "CHARGE"}
                          onChange={() => onModeChange("CHARGE")}
                          disabled={saving}
                        />
                        <Form.Check
                          type="radio"
                          id="cc-mode-refund"
                          name="cc-mode"
                          label="New total refund to the agent"
                          checked={mode === "REFUND"}
                          onChange={() => onModeChange("REFUND")}
                          disabled={saving}
                        />
                        <Form.Group className="mt-2">
                          <Form.Label className="small mb-1">
                            {mode === "REFUND" ? "Total refund" : "Cancellation charge"}{" "}
                            (AED, 0 to {money(detail.bookingAmount)}){" "}
                            <span className="text-danger">*</span>
                          </Form.Label>
                          <Form.Control
                            type="number"
                            min="0"
                            step="0.01"
                            max={detail.bookingAmount}
                            value={amount}
                            onChange={(e) => onAmountChange(e.target.value)}
                            isInvalid={fieldError.field === "amount"}
                            disabled={saving}
                          />
                          <Form.Control.Feedback type="invalid">
                            {fieldError.field === "amount" ? fieldError.message : ""}
                          </Form.Control.Feedback>
                          <Form.Text muted>
                            {mode === "REFUND"
                              ? `The whole refund for this booking, including the ${money(
                                  detail.currentRefund
                                )} already refunded — not only the extra amount.`
                              : `What the agent pays for this cancelled booking. Refund = ${money(
                                  detail.bookingAmount
                                )} − charge.`}
                          </Form.Text>
                        </Form.Group>
                      </Col>
                      <Col md={7}>
                        <Form.Group>
                          <Form.Label className="small mb-1">
                            Reason / negotiation remarks{" "}
                            <span className="text-danger">*</span>
                          </Form.Label>
                          <Form.Control
                            as="textarea"
                            rows={4}
                            maxLength={MAX_REMARKS}
                            value={remarks}
                            onChange={(e) => onRemarksChange(e.target.value)}
                            placeholder="e.g. Hotel agreed by phone on 5 Dec to refund 700; confirmed by email from the reservations manager"
                            isInvalid={fieldError.field === "remarks"}
                            disabled={saving}
                          />
                          <Form.Control.Feedback type="invalid">
                            {fieldError.field === "remarks" ? fieldError.message : ""}
                          </Form.Control.Feedback>
                          <Form.Text muted>
                            {remarks.length}/{MAX_REMARKS}
                          </Form.Text>
                        </Form.Group>
                      </Col>
                    </Row>
                    {formError && (
                      <Alert variant="danger" className="mt-3 mb-0 py-2 small">
                        {formError}
                      </Alert>
                    )}
                    {!preview && (
                      <div className="mt-3">
                        <Button
                          variant="outline-primary"
                          onClick={reviewChange}
                          disabled={previewing || saving}
                        >
                          {previewing && (
                            <Spinner animation="border" size="sm" className="me-1" />
                          )}
                          Review change
                        </Button>
                      </div>
                    )}

                    {/* Before → after, from the server's own calculation */}
                    {preview && (
                      <div className="mt-3">
                        <Table size="sm" bordered className="mb-2 align-middle small">
                          <thead className="table-light">
                            <tr>
                              <th />
                              <th className="text-end">Now</th>
                              <th className="text-end">After this change</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td>Cancellation charge</td>
                              <td className="text-end">{money(preview.previousCharge)}</td>
                              <td className="text-end fw-semibold">{money(preview.newCharge)}</td>
                            </tr>
                            <tr>
                              <td>% of booking</td>
                              <td className="text-end">{percent(preview.previousChargePercent)}</td>
                              <td className="text-end fw-semibold">{percent(preview.newChargePercent)}</td>
                            </tr>
                            <tr>
                              <td>Refund to the agent</td>
                              <td className="text-end">{money(preview.previousRefund)}</td>
                              <td className="text-end fw-semibold">{money(preview.newRefund)}</td>
                            </tr>
                            {preview.paymentChannel === "CREDIT" && (
                              <tr>
                                <td>Credit the booking holds</td>
                                <td className="text-end">{money(preview.creditHeldBefore)}</td>
                                <td className="text-end fw-semibold">{money(preview.creditHeldAfter)}</td>
                              </tr>
                            )}
                            {preview.paymentChannel === "CARD" && (
                              <tr>
                                <td>Refunded to the card</td>
                                <td className="text-end">{money(preview.cardRefundedBefore)}</td>
                                <td className="text-end fw-semibold">{money(preview.cardRefundedAfter)}</td>
                              </tr>
                            )}
                          </tbody>
                        </Table>
                        <Alert
                          variant={
                            preview.paymentChannel === "CARD"
                              ? "info"
                              : Number(preview.adjustmentAmount) >= 0
                              ? "success"
                              : "warning"
                          }
                          className="py-2 small mb-2"
                        >
                          {preview.effect}
                        </Alert>
                        {Array.isArray(preview.warnings) &&
                          preview.warnings.map((w, i) => (
                            <Alert key={i} variant="warning" className="py-2 small mb-2">
                              {w}
                            </Alert>
                          ))}
                        <div className="d-flex gap-2">
                          <Button
                            variant="primary"
                            onClick={saveChange}
                            disabled={saving}
                          >
                            {saving && (
                              <Spinner animation="border" size="sm" className="me-1" />
                            )}
                            Save change
                          </Button>
                          <Button
                            variant="outline-secondary"
                            onClick={() => setPreview(null)}
                            disabled={saving}
                          >
                            Edit
                          </Button>
                        </div>
                      </div>
                    )}
                  </Card.Body>
                </Card>
              )}

              {/* History */}
              <div className="fw-semibold small mb-2">Change history</div>
              {(!detail.history || detail.history.length === 0) ? (
                <div className="text-muted small">
                  No changes yet — the charge is what the cancellation kept.
                </div>
              ) : (
                <div className="table-responsive">
                  <Table size="sm" hover className="align-middle small mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>#</th>
                        <th>When</th>
                        <th>By</th>
                        <th className="text-end">Charge</th>
                        <th className="text-end">Refund</th>
                        <th>Money moved</th>
                        <th>Ledger</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.history.map((h) => (
                        <tr key={h.id}>
                          <td>{h.sequenceNo}</td>
                          <td className="text-nowrap">{formatDateTime(h.createdAt)}</td>
                          <td>{h.createdBy || "—"}</td>
                          <td className="text-end text-nowrap">
                            {money(h.previousCharge)} → <b>{money(h.newCharge)}</b>
                          </td>
                          <td className="text-end text-nowrap">
                            {money(h.previousRefund)} → <b>{money(h.newRefund)}</b>
                          </td>
                          <td className="text-nowrap">{movedLabel(h)}</td>
                          <td className="text-nowrap">
                            {h.paymentChannel === "CARD" ? (
                              <span className="text-muted">No credit moved</span>
                            ) : h.ledgerRecorded ? (
                              <Badge bg="success-subtle" text="success">
                                {money(h.ledgerAmount)}
                              </Badge>
                            ) : (
                              <Badge bg="warning-subtle" text="warning-emphasis">
                                no line
                              </Badge>
                            )}
                          </td>
                          <td style={{ minWidth: 200 }}>{h.remarks}</td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={closeBooking} disabled={saving}>
            Close
          </Button>
        </Modal.Footer>
      </Modal>
    </>
  );
}
