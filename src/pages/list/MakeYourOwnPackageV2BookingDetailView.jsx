/**
 * MakeYourOwnPackageV2BookingDetailView.jsx
 *
 * Full-page detail view for a single MYOP v2 booking. Replaces the
 * modal-based "View" that used to live in MakeYourOwnPackageV2BookingList.
 * The Voucher / Cancel row icons now sit at the bottom-left of this page
 * as buttons. All endpoints / behaviour are unchanged:
 *   - Detail fetch :  GET    /api/makeYourOwnPackageV2/booking/{id}
 *   - Voucher PDF  :  GET    /api/makeYourOwnPackageV2/booking/{id}/voucher
 *   - Send by mail :  POST   /api/makeYourOwnPackageV2/booking/send-pdf-email
 *                     { email, pdfUrl, bookingId }
 *   - Cancel       :  DELETE /api/makeYourOwnPackageV2/booking/{id}?reason=...
 *
 * The list row is forwarded via location.state.booking so the page has a
 * booking-code header even before the detail fetch resolves. On hard
 * refresh the route id alone drives the fetch and the page recovers.
 *
 * VISUAL NOTE: The presentation here is reskinned to match the Hotel
 * Booking detail view (BookingDetailedView.jsx) — same page wrapper,
 * header, card / InfoRow styling, action-button bar + booking-date
 * footer, and PDF/modal styling. Only the JSX presentation changed; the
 * data fetch, booking-id resolution, location.state handling, every
 * action handler / modal, all navigate targets and the default export
 * name are untouched.
 */
import React, { useEffect, useState } from "react";
import {
  Container,
  Row,
  Col,
  Form,
  Table,
  Spinner,
  Modal,
  Button,
  InputGroup,
} from "react-bootstrap";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import {
  FaEnvelope,
  FaPaperPlane,
  FaDownload,
  FaExclamationCircle,
  // Package footer = Hotel (2026-12-03): History modal icons.
  FaHistory,
  FaPlusCircle,
  FaCheckCircle,
  FaSyncAlt,
  FaTimesCircle,
  FaUserAlt,
  FaMapMarkerAlt,
  FaNetworkWired,
  FaCalendarAlt,
  FaClock,
} from "react-icons/fa";
import { toast } from "react-hot-toast";
import axiosInstance from "../../components/AxiosInstance";
import { blockSupplierBooking } from "../../utils/supplierBookingAccess";
import Sidebar from "../../components/Sidebar";
import TopBar from "../../components/TopBar";
import { ADDON_SERVICES_CATALOG } from "../../components/AddOnServicesPanel";

// ── Hotel-view visual system (copied from BookingDetailedView.jsx) ─────
const BUTTON_STYLE = {
  backgroundColor: "#c0392b",
  color: "#fff",
  border: "none",
  borderRadius: "3px",
  padding: "6px 14px",
  fontSize: "0.78rem",
  fontWeight: "600",
  cursor: "pointer",
  letterSpacing: "0.4px",
  whiteSpace: "nowrap",
};

// Purpose-based colour variants — same palette + assignments as
// BookingDetailedView.jsx so this MYOP v2 detail page reads as part of the
// same design system as /booking-details/hotel-booking/{id}. Base BUTTON_STYLE
// (size / padding / radius / weight / white text) is preserved; only the
// background colour changes.
//   success → Confirm / Reconfirm      danger    → Cancel
//   primary → Add / Edit / Update      info      → Voucher / Invoice docs
//   neutral → View / Back / Notes      accent    → Notes / Remarks
const BTN_SUCCESS = { ...BUTTON_STYLE, backgroundColor: "#16a34a" }; // Confirm
const BTN_TEAL = { ...BUTTON_STYLE, backgroundColor: "#0d9488" }; // Reconfirm
const BTN_DANGER = { ...BUTTON_STYLE, backgroundColor: "#dc2626" }; // Cancel
const BTN_PRIMARY = { ...BUTTON_STYLE, backgroundColor: "#2563eb" }; // Add New Item
const BTN_SKY = { ...BUTTON_STYLE, backgroundColor: "#3ba2e8" }; // Add Agent Reference
const BTN_INDIGO = { ...BUTTON_STYLE, backgroundColor: "#6366f1" }; // Confirmation No.
const BTN_INFO = { ...BUTTON_STYLE, backgroundColor: "#0891b2" }; // Voucher / Invoice
const BTN_ORANGE = { ...BUTTON_STYLE, backgroundColor: "#f0922b" }; // Resend Mail
const BTN_ACCENT = { ...BUTTON_STYLE, backgroundColor: "#7c3aed" }; // Booking Remark
const BTN_NEUTRAL = { ...BUTTON_STYLE, backgroundColor: "#64748b" }; // View / Back / Notes
const BTN_HISTORY = { ...BUTTON_STYLE, backgroundColor: "#334155" }; // Booking History

// Package v2 detail AED (2026-12-04): prices on this page were labelled with a
// hard-coded rupee sign ("₹ "), but the booking page (MakePkgBookingPageV2)
// quotes and saves every price in AED. Only the label changes; no amount is
// converted. Set back to "₹" to restore the old label.
const PRICE_CURRENCY = "AED";

const SECTION_HEADER = {
  backgroundColor: "#f0f0f0",
  padding: "7px 12px",
  fontWeight: "600",
  fontSize: "0.9rem",
  borderBottom: "1px solid #ddd",
  display: "flex",
  alignItems: "center",
  gap: "6px",
};

const INFO_LABEL = {
  fontWeight: "600",
  color: "#555",
  fontSize: "0.82rem",
  minWidth: "160px",
  display: "inline-block",
};

const INFO_VALUE = {
  color: "#222",
  fontSize: "0.82rem",
};

const card = {
  border: "1px solid #ddd",
  borderRadius: "4px",
  marginBottom: "14px",
  overflow: "hidden",
  backgroundColor: "#fff",
  boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
};

// Package footer = Hotel (2026-12-03): the footer's "Booking Date" now reads
// like the Hotel page ("27 Nov 2026 15:13:42") instead of the browser's
// locale format ("03/12/2026, 11:35:54"). Only the footer uses this helper.
// Old version:
// const formatDateTime = (dateStr) => {
//   if (!dateStr) return "-";
//   const d = new Date(dateStr);
//   return isNaN(d.getTime()) ? String(dateStr) : d.toLocaleString();
// };
const formatDateTime = (dateStr) => {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr);
  const pad = (n) => String(n).padStart(2, "0");
  const mon = d.toLocaleString("default", { month: "short" });
  return `${pad(d.getDate())} ${mon} ${d.getFullYear()} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}:${pad(d.getSeconds())}`;
};

// Package footer = Hotel (2026-12-03): sub-booking types offered by
// "ADD NEW ITEM", the same list as the Cab detail view. Each launches its own
// existing create flow with ?parentBookingCode set, so the backend gives the
// child the code "{package code}/{n}".
const ADD_NEW_ITEM_TYPES = [
  { key: "HOTEL", label: "Hotel Booking", route: "/new-booking/hotel" },
  { key: "HOTEL_24HR", label: "24 Hour Check-In", route: "/new-booking/hotel-24hr" },
  { key: "LONG_STAY", label: "Long Stay Booking", route: "/new-booking/long-stay" },
  { key: "DAY_STAY", label: "Day Stay Check-In", route: "/new-booking/day-stay" },
  { key: "GOV_EMPLOYEE", label: "Government Employee", route: "/new-booking/gov-employee" },
  { key: "STUDENT", label: "Student Booking", route: "/new-booking/student" },
  { key: "SENIOR_CITIZEN", label: "Senior Citizen Booking", route: "/new-booking/senior-citizen" },
  { key: "PACKAGE", label: "Package Booking", route: "/new-booking/package-search" },
];

// Package footer = Hotel (2026-12-03): colour + icon per History action, and
// date / time helpers for the History modal (ported from the Cab view).
const HISTORY_ACTION_META = {
  "Booking Created": { bg: "#e6f4ea", fg: "#1e7e34", icon: FaPlusCircle },
  "Booking Confirmed": { bg: "#e7f1ff", fg: "#1d4ed8", icon: FaCheckCircle },
  "Booking Reconfirmed": { bg: "#e0f2f1", fg: "#0d9488", icon: FaSyncAlt },
  "Booking Cancelled": { bg: "#fdecea", fg: "#c0392b", icon: FaTimesCircle },
};
const HISTORY_ACTION_FALLBACK = { bg: "#f1f5f9", fg: "#475569", icon: FaHistory };

const parseHistoryDate = (v) => {
  if (!v) return null;
  const d = new Date(String(v).replace(" ", "T"));
  return isNaN(d.getTime()) ? null : d;
};
const formatHistoryDate = (v) => {
  const d = parseHistoryDate(v);
  if (!d) return "-";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};
const formatHistoryTime = (v) => {
  const d = parseHistoryDate(v);
  if (!d) return "-";
  return d.toLocaleTimeString("en-GB", { hour12: false });
};

// Per-part status colouring — same logic as the hotel detail view, so the
// row → detail transition feels seamless. Confirmed / ReConfirmed → green,
// Cancelled → red, On Request → orange.
const StatusBadge = ({ status }) => {
  const colorFor = (part) => {
    const p = (part || "").trim().toUpperCase();
    if (p.startsWith("CONFIRMED") || p.startsWith("RECONFIRMED")) return "#16a34a";
    if (p.startsWith("COMPLETED")) return "#16a34a";
    if (p.startsWith("CANCELLED")) return "#dc2626";
    if (p === "ON REQUEST") return "#e67e22";
    return "#888";
  };
  const parts = String(status || "-").split("/");
  return (
    <span style={{ fontWeight: "700", fontSize: "0.85rem" }}>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span style={{ color: "#888" }}>/</span>}
          <span style={{ color: colorFor(part) }}>{part}</span>
        </React.Fragment>
      ))}
    </span>
  );
};

const _catalogByKey = ADDON_SERVICES_CATALOG.reduce((acc, svc) => {
  acc[svc.key] = svc;
  return acc;
}, {});
const _fieldLabel = (svcKey, fieldName) => {
  const svc = _catalogByKey[svcKey];
  if (!svc) return fieldName;
  const f = (svc.fields || []).find((x) => x.name === fieldName);
  return f ? f.label : fieldName;
};

export default function MakeYourOwnPackageV2BookingDetailView() {
  const { id: routeId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const rowStub = location.state?.booking || null;
  const bookingId = rowStub?.id || routeId;

  const [details, setDetails] = useState(rowStub);
  const [loadingDetails, setLoadingDetails] = useState(true);

  // Cancel modal
  const [showCancel, setShowCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  // Voucher modal — iframe preview + send-email form
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [pdfUrl, setPdfUrl] = useState("");
  const [loadingPdf, setLoadingPdf] = useState(false);

  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [sendingMail, setSendingMail] = useState(false);

  // ── Long-Stay-parity action state ──────────────────────────────────
  // Reconfirm (Confirm / Reject popup)
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmingBooking, setConfirmingBooking] = useState(false);

  // Reject (follow-up modal from Reconfirm → Reject)
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectedBy, setRejectedBy] = useState("");
  const [rejectedByError, setRejectedByError] = useState("");
  const [rejectionRemarks, setRejectionRemarks] = useState("");
  const [rejectingBooking, setRejectingBooking] = useState(false);

  // Agent Reference (GET prefill / POST agent-reference)
  const [showConfirmStatusModal, setShowConfirmStatusModal] = useState(false);
  const [confirmAgentLpo, setConfirmAgentLpo] = useState("");
  const [confirmAgentLpoError, setConfirmAgentLpoError] = useState("");
  const [updatingConfirmationStatus, setUpdatingConfirmationStatus] =
    useState(false);

  // Confirmation Number
  const [showConfirmationNoModal, setShowConfirmationNoModal] = useState(false);
  const [confirmationNoInput, setConfirmationNoInput] = useState("");
  const [confirmationNoError, setConfirmationNoError] = useState("");
  const [savingConfirmationNo, setSavingConfirmationNo] = useState(false);

  // Booking Remark
  const [showRemarkModal, setShowRemarkModal] = useState(false);
  const [remarkInput, setRemarkInput] = useState("");
  const [savingRemark, setSavingRemark] = useState(false);

  // Resend Mail to Agent
  const [resendingMail, setResendingMail] = useState(false);
  // Package resend popup (2026-12-03): the button opens a confirmation popup
  // and the mail goes only after "Send Mail".
  // Package resend voucher (2026-12-03): that popup is now the same document
  // preview popup the PROFORMA VOUCHER / VOUCHER buttons open (Globosoft
  // voucher, email box + Send Mail, Download, Close). pdfResendMode makes its
  // Send Mail resend the booking mail to the agent instead of mailing a link.
  // (Replaced: the separate Hotel-style resend popup showing the old plain
  // voucher — see package-resend-popup.patch.)
  const [pdfResendMode, setPdfResendMode] = useState(false);
  const [resendMailPreparing, setResendMailPreparing] = useState(false);

  // Package footer = Hotel (2026-12-03): state for the footer's new actions.
  // Which document the PDF preview shows (Voucher / Proforma Voucher /
  // Proforma Invoice / Invoice); the History modal; the Add New Item picker.
  const [pdfDoc, setPdfDoc] = useState({ type: "VOUCHER", label: "Voucher" });
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showAddItemModal, setShowAddItemModal] = useState(false);
  const [selectedAddItemType, setSelectedAddItemType] = useState(
    ADD_NEW_ITEM_TYPES[0].key,
  );

  // Package footer = Hotel (2026-12-03): the same agent-role gate as the
  // Hotel page — Confirmation No., Booking Remark and Notes are hidden from
  // Agent logins there. currentActiveRole isn't set for single-role logins,
  // so fall back to userRole. Visibility only; no API behaviour changes.
  const activeRole = String(sessionStorage.getItem("currentActiveRole") || "")
    .trim()
    .toUpperCase();
  const storedRoles = String(sessionStorage.getItem("userRole") || "").toUpperCase();
  const isAgentRole = activeRole
    ? activeRole === "AGENT"
    : storedRoles.includes("AGENT") && !storedRoles.includes("ADMIN");

  const fetchDetail = async () => {
    if (!bookingId) {
      toast.error("Booking id missing");
      setLoadingDetails(false);
      return;
    }
    setLoadingDetails(true);
    try {
      const res = await axiosInstance.get(
        `/api/makeYourOwnPackageV2/booking/${bookingId}`,
      );
      if (res.data) setDetails(res.data);
    } catch (e) {
      console.error("v2 booking detail error", e);
      toast.error("Failed to load booking details");
    } finally {
      setLoadingDetails(false);
    }
  };

  useEffect(() => {
    fetchDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId]);

  // ── Cancel ─────────────────────────────────────────────────────────
  const doCancel = async () => {
    if (!bookingId) return;
    // Cancel reason mandatory (2026-12-03): same as the Hotel page. The button
    // is already disabled without a reason; this guards any other way to submit.
    const reason = (cancelReason || "").trim();
    if (!reason) {
      toast.error("Please enter a cancellation reason.");
      return;
    }
    setCancelling(true);
    try {
      await axiosInstance.delete(
        `/api/makeYourOwnPackageV2/booking/${bookingId}`,
        // Cancel reason mandatory (2026-12-03) — was optional:
        // { params: { reason: cancelReason || "" } },
        { params: { reason } },
      );
      toast.success("Booking cancelled");
      setShowCancel(false);
      setCancelReason("");
      navigate(-1);
    } catch (e) {
      console.error("v2 cancel error", e);
      toast.error("Failed to cancel booking");
    } finally {
      setCancelling(false);
    }
  };

  // ── Voucher / PDF ──────────────────────────────────────────────────
  // Package footer = Hotel (2026-12-03): one opener for every document the
  // footer offers. The backend gateway already serves VOUCHER, INVOICE,
  // PROFORMA_VOUCHER and PROFORMA_INVOICE; the page used to ask for VOUCHER
  // only. Voucher behaviour is unchanged (onVoucher below).
  const openDocument = async (type, label) => {
    if (!bookingId) return;
    setPdfDoc({ type, label });
    setPdfResendMode(false); // Package resend voucher (2026-12-03)
    setEmail("");
    setEmailError("");
    setPdfUrl("");
    setShowPdfModal(true);
    setLoadingPdf(true);
    try {
      const res = await axiosInstance.get(
        `/api/make-your-own-package-v2/${bookingId}/pdf?type=${type}`,
      );
      if (res.data?.status === "SUCCESS" && res.data?.pdfUrl) {
        setPdfUrl(res.data.pdfUrl);
      } else {
        toast.error(res.data?.message || `Failed to generate ${label.toLowerCase()}`);
        setShowPdfModal(false);
      }
    } catch (e) {
      console.error(`${type} error`, e);
      toast.error(`Failed to generate ${label.toLowerCase()}`);
      setShowPdfModal(false);
    } finally {
      setLoadingPdf(false);
    }
  };
  const onVoucher = () => openDocument("VOUCHER", "Voucher");
  // Old version (Voucher only):
  // const onVoucher = async () => {
  //   if (!bookingId) return;
  //   setEmail("");
  //   setEmailError("");
  //   setPdfUrl("");
  //   setShowPdfModal(true);
  //   setLoadingPdf(true);
  //   try {
  //     const res = await axiosInstance.get(
  //       `/api/make-your-own-package-v2/${bookingId}/pdf?type=VOUCHER`,
  //     );
  //     if (res.data?.status === "SUCCESS" && res.data?.pdfUrl) {
  //       setPdfUrl(res.data.pdfUrl);
  //     } else {
  //       toast.error(res.data?.message || "Failed to generate voucher");
  //       setShowPdfModal(false);
  //     }
  //   } catch (e) {
  //     console.error("voucher error", e);
  //     toast.error("Failed to generate voucher");
  //     setShowPdfModal(false);
  //   } finally {
  //     setLoadingPdf(false);
  //   }
  // };

  const closePdfModal = () => {
    setShowPdfModal(false);
    setPdfUrl("");
    setEmail("");
    setEmailError("");
    setPdfResendMode(false); // Package resend voucher (2026-12-03)
  };

  const handleSendMail = async () => {
    // Package resend voucher (2026-12-03): opened from RESEND MAIL TO AGENT,
    // Send Mail resends the booking mail to the agent.
    if (pdfResendMode) {
      submitResendMail();
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError("Enter a valid email address");
      return;
    }
    setEmailError("");
    setSendingMail(true);
    try {
      const res = await axiosInstance.post(
        "/api/makeYourOwnPackageV2/booking/send-pdf-email",
        {
          email,
          pdfUrl,
          bookingId,
          // Package email = previewed doc (2026-12-03): which document to mail.
          docType: pdfDoc.type,
        },
      );
      if (res.data?.status === "SUCCESS") {
        // Package email = previewed doc (2026-12-03) — was: "Voucher emailed to "
        toast.success(`${pdfDoc.label} emailed to ${email}`);
        setEmail("");
      } else {
        toast.error(res.data?.message || "Failed to send email");
      }
    } catch (e) {
      console.error("send mail error", e);
      toast.error("Failed to send email");
    } finally {
      setSendingMail(false);
    }
  };

  // ── Status helpers (mirror LongStayBookingDetailView) ──────────────
  const normalizedStatus = String(details?.confirmationStatus || "")
    .replace(/\s+/g, "")
    .toUpperCase();
  const isCancelled =
    !!details?.isCancelled ||
    String(details?.bookingStatus || "").trim().toUpperCase() === "CANCELLED" ||
    normalizedStatus === "CANCELLED";
  // Final docs once reconfirmed/completed; otherwise Proforma equivalents.
  const showsFinalDocs =
    details?.reconfirmation === true ||
    normalizedStatus === "RECONFIRMED" ||
    normalizedStatus === "COMPLETED";
  // Agent Reference / Confirmation No. only once Confirmed-or-later.
  const isConfirmedOrLater =
    normalizedStatus === "CONFIRMED" ||
    normalizedStatus === "RECONFIRMED" ||
    normalizedStatus === "COMPLETED" ||
    details?.reconfirmation === true;

  // Display status string for the header / status rows — surfaces an
  // explicit Cancelled label, else falls back to the booking status.
  const displayStatus = isCancelled
    ? "Cancelled"
    : String(details?.bookingStatus || "Confirmed").trim();

  // Package footer = Hotel (2026-12-03): booking events for the HISTORY
  // modal, built from the loaded detail (no extra API call), as on the Cab
  // page. Only events with a real timestamp are listed, never made up. The
  // package detail carries only bookingDate today; the reconfirm / cancel
  // rows appear by themselves if the backend later sends those times.
  const bookingHistory = (() => {
    if (!details) return [];
    const events = [];
    if (details.bookingDate) {
      events.push({
        action: "Booking Created",
        at: details.bookingDate,
        by: details.createdBy || details.agentName || "-",
        location: details.bookingLocation,
        ip: details.ipAddress,
      });
    }
    if (details.reconfirmedDate) {
      events.push({
        action: "Booking Reconfirmed",
        at: details.reconfirmedDate,
        by: details.reconfirmedBy || "-",
      });
    }
    const cancelledAt = details.cancelledAt || details.cancelledDate;
    if (isCancelled && cancelledAt) {
      events.push({
        action: "Booking Cancelled",
        at: cancelledAt,
        by: details.cancelledBy || "-",
      });
    }
    return events.sort((a, b) => {
      const da = parseHistoryDate(a.at)?.getTime() ?? 0;
      const db = parseHistoryDate(b.at)?.getTime() ?? 0;
      return da - db;
    });
  })();

  // Package footer = Hotel (2026-12-03): ADD NEW ITEM, as on the Cab page —
  // pick a booking type, then its own create flow opens with
  // ?parentBookingCode set to this package's code.
  const addItemParentCode = () => details?.bookingCode || "";

  const openAddItemModal = () => {
    if (!addItemParentCode()) {
      toast.error("Cannot add new item — booking code missing");
      return;
    }
    setSelectedAddItemType(ADD_NEW_ITEM_TYPES[0].key);
    setShowAddItemModal(true);
  };

  const submitAddItem = () => {
    const chosen = ADD_NEW_ITEM_TYPES.find((t) => t.key === selectedAddItemType);
    const parent = addItemParentCode();
    if (!chosen || !parent) {
      toast.error("Cannot add new item — booking code missing");
      return;
    }
    setShowAddItemModal(false);
    navigate(`${chosen.route}?parentBookingCode=${encodeURIComponent(parent)}`);
  };

  // ── Reconfirm ──────────────────────────────────────────────────────
  const openConfirmModal = () => setShowConfirmModal(true);

  const confirmBooking = async () => {
    // Supplier logins may not confirm a booking.
    if (blockSupplierBooking()) return;
    if (!bookingId) return;
    try {
      setConfirmingBooking(true);
      await axiosInstance.patch(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/confirmation-status`,
        { confirmStatus: true },
      );
      setShowConfirmModal(false);
      toast.success("Booking reconfirmed successfully!");
      await fetchDetail();
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Failed to reconfirm booking. Please try again.",
      );
    } finally {
      setConfirmingBooking(false);
    }
  };

  // ── Reject (Reconfirm popup → "Reject") ────────────────────────────
  const openRejectModal = () => {
    setShowConfirmModal(false);
    setRejectedBy("");
    setRejectedByError("");
    setRejectionRemarks("");
    setShowRejectModal(true);
  };

  const rejectBooking = async () => {
    const rb = (rejectedBy || "").trim();
    if (!rb) {
      setRejectedByError("Rejected By is required");
      return;
    }
    setRejectedByError("");
    try {
      setRejectingBooking(true);
      await axiosInstance.patch(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/confirmation-status`,
        {
          action: "REJECT",
          rejectedBy: rb,
          rejectionRemarks: (rejectionRemarks || "").trim() || null,
        },
      );
      setShowRejectModal(false);
      toast.success("Booking rejected.");
      await fetchDetail();
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Failed to reject booking. Please try again.",
      );
    } finally {
      setRejectingBooking(false);
    }
  };

  // ── Agent Reference (prefill via GET, save via POST) ───────────────
  const openConfirmStatusModal = async () => {
    setConfirmAgentLpo("");
    setConfirmAgentLpoError("");
    setShowConfirmStatusModal(true);
    try {
      const res = await axiosInstance.get(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/agent-reference`,
      );
      const saved = res?.data?.agentLpo;
      if (saved) setConfirmAgentLpo(saved);
    } catch (err) {
      console.warn("Could not prefill agent reference:", err?.message);
    }
  };

  const updateConfirmationStatus = async () => {
    const lpoTrimmed = (confirmAgentLpo || "").trim();
    if (!lpoTrimmed) {
      setConfirmAgentLpoError("Agent Reference is required");
      return;
    }
    setConfirmAgentLpoError("");
    try {
      setUpdatingConfirmationStatus(true);
      await axiosInstance.post(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/agent-reference`,
        { agentLpo: lpoTrimmed },
      );
      setShowConfirmStatusModal(false);
      toast.success("Agent Reference updated successfully");
      await fetchDetail();
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Failed to update Agent Reference. Please try again.",
      );
    } finally {
      setUpdatingConfirmationStatus(false);
    }
  };

  // ── Confirmation Number (prefill from agent-reference, save via PATCH) ──
  const openConfirmationNoModal = async () => {
    setConfirmationNoInput("");
    setConfirmationNoError("");
    setShowConfirmationNoModal(true);
    try {
      const res = await axiosInstance.get(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/agent-reference`,
      );
      const saved = res?.data?.confirmationNumber;
      if (saved) setConfirmationNoInput(saved);
    } catch (err) {
      console.warn("Could not prefill confirmation number:", err?.message);
    }
  };

  const saveConfirmationNo = async () => {
    const value = (confirmationNoInput || "").trim();
    if (!value) {
      setConfirmationNoError("Confirmation Number is required");
      return;
    }
    setConfirmationNoError("");
    try {
      setSavingConfirmationNo(true);
      await axiosInstance.patch(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/confirmation-status`,
        { action: "CONFIRMATION_NO", confirmationNumber: value },
      );
      setShowConfirmationNoModal(false);
      toast.success("Confirmation number saved successfully!");
      await fetchDetail();
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Failed to save confirmation number. Please try again.",
      );
    } finally {
      setSavingConfirmationNo(false);
    }
  };

  // ── Booking Remark ─────────────────────────────────────────────────
  const openRemarkModal = () => {
    setRemarkInput(details?.remarks || "");
    setShowRemarkModal(true);
  };

  const saveRemark = async () => {
    const text = (remarkInput || "").trim();
    if (!text) {
      toast.error("Remark cannot be empty");
      return;
    }
    try {
      setSavingRemark(true);
      await axiosInstance.post(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/remark`,
        { remarks: text },
      );
      setShowRemarkModal(false);
      toast.success("Remark saved successfully");
      await fetchDetail();
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Failed to save remark. Please try again.",
      );
    } finally {
      setSavingRemark(false);
    }
  };

  // ── Resend Mail to Agent ───────────────────────────────────────────
  // Package resend popup (2026-12-03): the button used to send at once.
  // Old version, kept for reference:
  // const resendMailToAgent = async () => {
  //   try {
  //     setResendingMail(true);
  //     await axiosInstance.post(
  //       `/api/makeYourOwnPackageV2/booking/${bookingId}/resend-mail`,
  //     );
  //     toast.success("Mail resent to agent successfully!");
  //   } catch (error) {
  //     toast.error(
  //       error.response?.data?.message ||
  //         "Failed to resend mail to agent. Please try again.",
  //     );
  //   } finally {
  //     setResendingMail(false);
  //   }
  // };

  /**
   * Package resend voucher (2026-12-03): RESEND MAIL TO AGENT opens the same
   * document preview popup as the PROFORMA VOUCHER / VOUCHER buttons, showing
   * the Globosoft voucher the mail attaches — the Proforma Voucher until the
   * booking is reconfirmed, then the Voucher (the Hotel page's rule; a
   * cancelled booking also uses the Voucher). Two calls fill it:
   *   1) /make-your-own-package-v2/{id}/pdf?type=… — the voucher, in the iframe.
   *   2) /api/agent/{agentId} — the agent's email, pre-filled and editable.
   * The mail goes only after Send Mail (submitResendMail).
   * (Replaced: a separate popup showing the old plain voucher from
   * /booking/{id}/voucher — see package-resend-popup.patch.)
   */
  const resendDoc =
    isCancelled || showsFinalDocs
      ? { type: "VOUCHER", label: "Voucher" }
      : { type: "PROFORMA_VOUCHER", label: "Proforma Voucher" };

  const openResendMailModal = async () => {
    if (!bookingId) return;
    const doc = resendDoc;
    setPdfDoc(doc);
    setPdfResendMode(true);
    setEmail("");
    setEmailError("");
    setPdfUrl("");
    setShowPdfModal(true);
    setLoadingPdf(true);
    setResendMailPreparing(true);
    try {
      const agentId = details?.agentId
        ? Number(String(details.agentId).trim())
        : null;
      const [docRes, agentRes] = await Promise.all([
        axiosInstance
          .get(`/api/make-your-own-package-v2/${bookingId}/pdf?type=${doc.type}`)
          .catch(() => null),
        agentId
          ? axiosInstance.get(`/api/agent/${agentId}`).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (docRes?.data?.status === "SUCCESS" && docRes.data.pdfUrl) {
        setPdfUrl(docRes.data.pdfUrl);
      } else {
        toast.error(docRes?.data?.message || `Failed to generate ${doc.label.toLowerCase()}`);
      }
      const a = agentRes?.data || {};
      setEmail(a.personalEmail || a.financeManagerEmail || a.gmEmail || "");
    } finally {
      setLoadingPdf(false);
      setResendMailPreparing(false);
    }
  };

  const submitResendMail = async () => {
    const to = (email || "").trim();
    if (!to) {
      setEmailError("Recipient email is required");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      setEmailError("Enter a valid email address");
      return;
    }
    setEmailError("");
    try {
      setSendingMail(true);
      setResendingMail(true);
      const response = await axiosInstance.post(
        `/api/makeYourOwnPackageV2/booking/${bookingId}/resend-mail`,
        null,
        { params: { email: to, docType: pdfDoc.type } },
      );
      if (response.data && response.data.success !== false) {
        toast.success(
          response.data?.message || "Mail resent to agent successfully!",
        );
        closePdfModal();
      } else {
        toast.error(response.data?.message || "Failed to resend mail.");
      }
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Failed to resend mail to agent. Please try again.",
      );
    } finally {
      setSendingMail(false);
      setResendingMail(false);
    }
  };

  return (
    <div className="min-vh-100 bg-light d-flex flex-column">
      <TopBar />
      <div className="d-flex flex-grow-1">
        <Sidebar />
        <main className="flex-grow-1 p-4" style={{ overflow: "auto" }}>
          <Container fluid style={{ maxWidth: "1100px" }}>
            {/* ── Header (Back + title) ── */}
            <div className="mb-3 d-flex align-items-center flex-wrap gap-2">
              <button
                style={BTN_NEUTRAL}
                onClick={() => navigate(-1)}
              >
                ← Back
              </button>
              <span
                style={{
                  marginLeft: "12px",
                  fontWeight: "700",
                  fontSize: "1.1rem",
                  color: "#333",
                }}
              >
                Booking Details
              </span>
            </div>

            {loadingDetails && !details ? (
              <div className="text-center py-5">
                <Spinner animation="border" style={{ color: "#c0392b" }} />
                <p className="mt-3 text-muted">Loading booking details...</p>
              </div>
            ) : !details ? (
              <div className="text-center py-5 text-muted">
                Booking not found.
              </div>
            ) : (
              <>
                {/* ── Customer Information ──────────────────────────── */}
                <div style={card}>
                  <div style={SECTION_HEADER}>Customer Information</div>
                  <div style={{ padding: "12px 16px" }}>
                    <Row>
                      <Col md={6}>
                        <InfoRow
                          label="Name"
                          value={
                            [
                              details.salutation,
                              details.customerFirstName,
                              details.customerLastName,
                            ]
                              .filter(Boolean)
                              .join(" ") || "-"
                          }
                        />
                        <InfoRow label="Email" value={details.customerEmail} />
                        <InfoRow label="Phone" value={details.customerPhone} />
                      </Col>
                      <Col md={6}>
                        <InfoRow
                          label="Passport"
                          value={details.customerPassport}
                        />
                        <InfoRow
                          label="Nationality"
                          value={details.customerNationality}
                        />
                        <InfoRow label="Agent" value={details.agentName} />
                      </Col>
                    </Row>
                  </div>
                </div>

                {/* ── Policy Acceptance ─────────────────────────────── */}
                <div style={card}>
                  <div style={SECTION_HEADER}>Policy Acceptance</div>
                  <div style={{ padding: "12px 16px" }}>
                    <Row>
                      <Col md={6}>
                        <InfoRow
                          label="Terms & Conditions"
                          value={
                            details.acceptedTerms ? (
                              <span style={{ color: "#16a34a", fontWeight: 600 }}>
                                Accepted
                              </span>
                            ) : (
                              <span style={{ color: "#888" }}>Not recorded</span>
                            )
                          }
                        />
                        <InfoRow
                          label="Cancellation Policies"
                          value={
                            details.acceptedCancellation ? (
                              <span style={{ color: "#16a34a", fontWeight: 600 }}>
                                Accepted
                              </span>
                            ) : (
                              <span style={{ color: "#888" }}>Not recorded</span>
                            )
                          }
                        />
                      </Col>
                      <Col md={6}>
                        <InfoRow
                          label="Accepted On"
                          value={
                            details.acceptedAt
                              ? new Date(details.acceptedAt).toLocaleString()
                              : "-"
                          }
                        />
                      </Col>
                    </Row>
                  </div>
                </div>

                {/* ── Booking Summary ───────────────────────────────── */}
                <div style={card}>
                  <div style={SECTION_HEADER}>Booking Summary</div>
                  <div style={{ padding: "12px 16px" }}>
                    <Row>
                      <Col md={6}>
                        <InfoRow
                          label="Booking Code"
                          value={details.bookingCode}
                        />
                        <InfoRow
                          label="Booking Date"
                          value={
                            details.bookingDate
                              ? new Date(details.bookingDate).toLocaleString()
                              : "-"
                          }
                        />
                        <InfoRow label="Tour Date" value={details.tourDate} />
                        <InfoRow
                          label="Status"
                          value={<StatusBadge status={displayStatus} />}
                        />
                      </Col>
                      <Col md={6}>
                        <InfoRow
                          label="Payment Mode"
                          value={details.paymentMode}
                        />
                        <InfoRow
                          label="Selling Price"
                          value={`${PRICE_CURRENCY} ${Number(
                            details.sellingPrice || 0,
                          ).toLocaleString()}`}
                        />
                        <InfoRow
                          label="Total Price"
                          value={`${PRICE_CURRENCY} ${Number(
                            details.totalPrice || 0,
                          ).toLocaleString()}`}
                        />
                      </Col>
                    </Row>
                  </div>
                </div>

                {/* ── Hotels ────────────────────────────────────────── */}
                {details.hotels?.length > 0 && (
                  <div style={card}>
                    <div style={SECTION_HEADER}>Hotels</div>
                    <div style={{ padding: "10px 16px 4px" }}>
                      <Table
                        bordered
                        size="sm"
                        style={{ fontSize: "0.82rem", marginBottom: "8px" }}
                      >
                        <thead style={{ backgroundColor: "#f8f8f8" }}>
                          <tr>
                            <th>#</th>
                            <th>Hotel</th>
                            <th>Room</th>
                            <th>Check-in / Out</th>
                            <th>Pax</th>
                            <th>Rate</th>
                          </tr>
                        </thead>
                        <tbody>
                          {details.hotels.map((h, i) => (
                            <tr key={i}>
                              <td>{i + 1}</td>
                              <td>{h.hotelName || `#${h.hotelId}`}</td>
                              <td>{h.roomCategory || "-"}</td>
                              <td>
                                {h.checkIn || "-"} → {h.checkOut || "-"}
                              </td>
                              <td>
                                {h.noOfAdults || 0}A / {h.noOfChildren || 0}C
                              </td>
                              <td>
                                {PRICE_CURRENCY} {Number(h.totalRate || 0).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  </div>
                )}

                {/* ── Transfers ─────────────────────────────────────── */}
                {details.cabs?.length > 0 && (
                  <div style={card}>
                    <div style={SECTION_HEADER}>Transfers</div>
                    <div style={{ padding: "10px 16px 4px" }}>
                      <Table
                        bordered
                        size="sm"
                        style={{ fontSize: "0.82rem", marginBottom: "8px" }}
                      >
                        <thead style={{ backgroundColor: "#f8f8f8" }}>
                          <tr>
                            <th>#</th>
                            <th>Cab</th>
                            <th>Pickup → Dropoff</th>
                            <th>Date</th>
                            <th>Pax</th>
                            <th>Rate</th>
                          </tr>
                        </thead>
                        <tbody>
                          {details.cabs.map((c, i) => (
                            <tr key={i}>
                              <td>{i + 1}</td>
                              <td>{c.cabName || `#${c.cabId}`}</td>
                              <td>
                                {c.pickupName || "-"}
                                {c.pickupTime ? ` @ ${c.pickupTime}` : ""} →{" "}
                                {c.dropoffName || "-"}
                                {c.dropoffTime ? ` @ ${c.dropoffTime}` : ""}
                              </td>
                              <td>
                                {c.pickupDate || "-"}
                                {c.dropoffDate ? ` → ${c.dropoffDate}` : ""}
                              </td>
                              <td>
                                {c.noOfAdult || 0}A / {c.noOfChild || 0}C
                              </td>
                              <td>
                                {PRICE_CURRENCY} {Number(c.totalRate || 0).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  </div>
                )}

                {/* ── Tours & Activities ────────────────────────────── */}
                {details.activities?.length > 0 && (
                  <div style={card}>
                    <div style={SECTION_HEADER}>Tours &amp; Activities</div>
                    <div style={{ padding: "10px 16px 4px" }}>
                      <Table
                        bordered
                        size="sm"
                        style={{ fontSize: "0.82rem", marginBottom: "8px" }}
                      >
                        <thead style={{ backgroundColor: "#f8f8f8" }}>
                          <tr>
                            <th>#</th>
                            <th>Activity</th>
                            <th>Date</th>
                            <th>Pax</th>
                            <th>Rate</th>
                          </tr>
                        </thead>
                        <tbody>
                          {details.activities.map((a, i) => (
                            <tr key={i}>
                              <td>{i + 1}</td>
                              <td>{a.activityName || `#${a.activityId}`}</td>
                              <td>{a.tourDate || "-"}</td>
                              <td>
                                {a.noOfAdult || 0}A / {a.noOfChild || 0}C
                              </td>
                              <td>
                                {PRICE_CURRENCY} {Number(a.totalRate || 0).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  </div>
                )}

                {/* ── Guests — full pax manifest. The lead traveller is
                    flagged "Primary" and surfaces booking-owner contact
                    details. ───────────────────────────────────────── */}
                {details.guests?.length > 0 && (
                  <div style={card}>
                    <div style={SECTION_HEADER}>
                      Guests ({details.guests.length})
                    </div>
                    <div style={{ padding: "10px 16px 4px" }}>
                      <Table
                        bordered
                        size="sm"
                        style={{ fontSize: "0.8rem", marginBottom: "8px" }}
                      >
                        <thead style={{ backgroundColor: "#f8f8f8" }}>
                          <tr>
                            <th style={{ width: 40 }}>S.No</th>
                            <th style={{ width: 90 }}>Type</th>
                            <th>Name</th>
                            <th style={{ width: 80 }}>Gender</th>
                            <th style={{ width: 70 }}>Age</th>
                            <th>Contact / Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {details.guests.map((g, i) => {
                            const isPrimary = g.primaryGuest === true;
                            const contactBits = [];
                            if (g.email) contactBits.push(`✉ ${g.email}`);
                            if (g.phone) contactBits.push(`☎ ${g.phone}`);
                            if (g.passportNo)
                              contactBits.push(`Passport: ${g.passportNo}`);
                            if (g.nativeCountry)
                              contactBits.push(
                                `Nationality: ${g.nativeCountry}`,
                              );
                            if (g.agentLpo)
                              contactBits.push(`LPO: ${g.agentLpo}`);
                            return (
                              <tr key={i}>
                                <td>{i + 1}</td>
                                <td>
                                  {g.isChild ? "CHD" : "ADT"}
                                  {isPrimary && (
                                    <span
                                      style={{
                                        marginLeft: 6,
                                        fontSize: "0.65rem",
                                        fontWeight: 700,
                                        color: "#fff",
                                        backgroundColor: "#0dcaf0",
                                        borderRadius: 3,
                                        padding: "1px 6px",
                                      }}
                                    >
                                      Primary
                                    </span>
                                  )}
                                </td>
                                <td>
                                  {[
                                    g.salutation,
                                    g.firstName,
                                    g.middleName,
                                    g.lastName,
                                  ]
                                    .filter(Boolean)
                                    .join(" ") || ""}
                                </td>
                                <td>{g.gender || ""}</td>
                                <td>{g.age || ""}</td>
                                <td>
                                  {contactBits.length
                                    ? contactBits.join(" · ")
                                    : ""}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </div>
                  </div>
                )}

                {/* ── Add-On Services ───────────────────────────────── */}
                {details.addOnServices &&
                  Object.keys(details.addOnServices).length > 0 && (
                    <div style={card}>
                      <div style={SECTION_HEADER}>Add-On Services</div>
                      <div style={{ padding: "12px 16px" }}>
                        <Row className="g-2">
                          {Object.entries(details.addOnServices).map(
                            ([svcKey, data]) => {
                              if (!data || data.enabled !== true) return null;
                              const svc = _catalogByKey[svcKey];
                              const label = svc ? svc.label : svcKey;
                              const filled = Object.entries(data || {}).filter(
                                ([k, v]) =>
                                  k !== "enabled" &&
                                  v !== undefined &&
                                  v !== null &&
                                  v !== "",
                              );
                              return (
                                <Col md={6} key={svcKey}>
                                  <div
                                    style={{
                                      border: "1px solid #ddd",
                                      borderRadius: 4,
                                      overflow: "hidden",
                                      height: "100%",
                                      backgroundColor: "#fff",
                                    }}
                                  >
                                    <div
                                      style={{
                                        backgroundColor: "#f0f0f0",
                                        padding: "6px 10px",
                                        fontWeight: 600,
                                        fontSize: "0.82rem",
                                        borderBottom: "1px solid #ddd",
                                      }}
                                    >
                                      {label}
                                    </div>
                                    <div style={{ padding: "8px 10px" }}>
                                      {filled.length === 0 ? (
                                        <span
                                          style={{
                                            fontSize: "0.78rem",
                                            color: "#888",
                                            fontStyle: "italic",
                                          }}
                                        >
                                          Enabled (no extra details)
                                        </span>
                                      ) : (
                                        filled.map(([k, v]) => (
                                          <InfoRow
                                            key={k}
                                            label={_fieldLabel(svcKey, k)}
                                            value={String(v)}
                                          />
                                        ))
                                      )}
                                    </div>
                                  </div>
                                </Col>
                              );
                            },
                          )}
                        </Row>
                      </div>
                    </div>
                  )}

                {/* ── Action Buttons ──────────────────────────────────
                    Package footer = Hotel (2026-12-03): rebuilt to match the
                    Hotel booking page footer (BookingDetailedView.jsx) — same
                    buttons, order, colours and agent-role visibility:
                      live:      ADD NEW ITEM · CANCEL · RECONFIRM ·
                                 PROFORMA VOUCHER · PROFORMA INVOICE (or
                                 VOUCHER · INVOICE once reconfirmed) ·
                                 ADD AGENT REFERENCE · CONFIRMATION NO. ·
                                 RESEND MAIL TO AGENT · BOOKING REMARK ·
                                 NOTES · HISTORY
                      cancelled: PROFORMA VOUCHER · PROFORMA INVOICE (or
                                 INVOICE if it was reconfirmed) · ADD AGENT
                                 REFERENCE · CONFIRMATION NO. · RESEND MAIL ·
                                 BOOKING REMARK · NOTES · HISTORY
                    Each button keeps this page's own handler (cancel, reconfirm,
                    agent reference, confirmation no., resend mail, remark, notes
                    page). The old footer is commented out below. */}
                {isCancelled && (
                  <div
                    style={{
                      marginBottom: "10px",
                      display: "flex",
                      gap: "8px",
                      flexWrap: "wrap",
                    }}
                  >
                    {showsFinalDocs ? (
                      <button
                        style={BTN_INFO}
                        onClick={() => openDocument("INVOICE", "Invoice")}
                      >
                        INVOICE
                      </button>
                    ) : (
                      <>
                        <button
                          style={BTN_INFO}
                          onClick={() =>
                            openDocument("PROFORMA_VOUCHER", "Proforma Voucher")
                          }
                        >
                          PROFORMA VOUCHER
                        </button>
                        <button
                          style={BTN_INFO}
                          onClick={() =>
                            openDocument("PROFORMA_INVOICE", "Proforma Invoice")
                          }
                        >
                          PROFORMA INVOICE
                        </button>
                      </>
                    )}

                    <button
                      style={BTN_SKY}
                      onClick={() => {
                        if (!isConfirmedOrLater) {
                          toast.error(
                            "Agent Reference can only be added once the booking is Confirmed or ReConfirmed.",
                          );
                          return;
                        }
                        openConfirmStatusModal();
                      }}
                    >
                      ADD AGENT REFERENCE
                    </button>

                    {!isAgentRole && (
                      <button
                        style={BTN_INDIGO}
                        onClick={() => {
                          if (!isConfirmedOrLater) {
                            toast.error(
                              "Confirmation Number can only be added once the booking is Confirmed or ReConfirmed.",
                            );
                            return;
                          }
                          openConfirmationNoModal();
                        }}
                      >
                        CONFIRMATION NO.
                      </button>
                    )}

                    {/* Package resend popup (2026-12-03): opens the Hotel-style
                        confirmation popup — was onClick={resendMailToAgent}. */}
                    <button
                      style={BTN_ORANGE}
                      onClick={openResendMailModal}
                      disabled={resendingMail || resendMailPreparing}
                    >
                      {resendingMail
                        ? "SENDING..."
                        : resendMailPreparing
                        ? "LOADING..."
                        : "RESEND MAIL TO AGENT"}
                    </button>

                    {!isAgentRole && (
                      <button style={BTN_ACCENT} onClick={openRemarkModal}>
                        BOOKING REMARK
                      </button>
                    )}

                    {!isAgentRole && (
                      <button
                        style={BTN_NEUTRAL}
                        onClick={() =>
                          navigate(
                            `/booking-details/make-your-own-package-v2/${bookingId}/notes`,
                          )
                        }
                      >
                        NOTES
                      </button>
                    )}

                    <button
                      style={BTN_HISTORY}
                      onClick={() => setShowHistoryModal(true)}
                    >
                      HISTORY
                    </button>
                  </div>
                )}
                {!isCancelled && (
                  <div
                    style={{
                      marginBottom: "10px",
                      display: "flex",
                      gap: "8px",
                      flexWrap: "wrap",
                    }}
                  >
                    <button style={BTN_PRIMARY} onClick={openAddItemModal}>
                      ADD NEW ITEM
                    </button>

                    <button
                      style={BTN_DANGER}
                      onClick={() => setShowCancel(true)}
                      title="Cancel booking"
                    >
                      CANCEL
                    </button>

                    {!showsFinalDocs && (
                      <button style={BTN_TEAL} onClick={openConfirmModal}>
                        RECONFIRM
                      </button>
                    )}

                    {!showsFinalDocs ? (
                      <>
                        <button
                          style={BTN_INFO}
                          onClick={() =>
                            openDocument("PROFORMA_VOUCHER", "Proforma Voucher")
                          }
                        >
                          PROFORMA VOUCHER
                        </button>
                        <button
                          style={BTN_INFO}
                          onClick={() =>
                            openDocument("PROFORMA_INVOICE", "Proforma Invoice")
                          }
                        >
                          PROFORMA INVOICE
                        </button>
                      </>
                    ) : (
                      <>
                        <button style={BTN_INFO} onClick={onVoucher}>
                          VOUCHER
                        </button>
                        <button
                          style={BTN_INFO}
                          onClick={() => openDocument("INVOICE", "Invoice")}
                        >
                          INVOICE
                        </button>
                      </>
                    )}

                    <button
                      style={BTN_SKY}
                      onClick={() => {
                        if (!isConfirmedOrLater) {
                          toast.error(
                            "Agent Reference can only be added once the booking is Confirmed or ReConfirmed.",
                          );
                          return;
                        }
                        openConfirmStatusModal();
                      }}
                    >
                      ADD AGENT REFERENCE
                    </button>

                    {!isAgentRole && (
                      <button
                        style={BTN_INDIGO}
                        onClick={() => {
                          if (!isConfirmedOrLater) {
                            toast.error(
                              "Confirmation Number can only be added once the booking is Confirmed or ReConfirmed.",
                            );
                            return;
                          }
                          openConfirmationNoModal();
                        }}
                      >
                        CONFIRMATION NO.
                      </button>
                    )}

                    {/* Package resend popup (2026-12-03): opens the Hotel-style
                        confirmation popup — was onClick={resendMailToAgent}. */}
                    <button
                      style={BTN_ORANGE}
                      onClick={openResendMailModal}
                      disabled={resendingMail || resendMailPreparing}
                    >
                      {resendingMail
                        ? "SENDING..."
                        : resendMailPreparing
                        ? "LOADING..."
                        : "RESEND MAIL TO AGENT"}
                    </button>

                    {!isAgentRole && (
                      <button style={BTN_ACCENT} onClick={openRemarkModal}>
                        BOOKING REMARK
                      </button>
                    )}

                    {!isAgentRole && (
                      <button
                        style={BTN_NEUTRAL}
                        onClick={() =>
                          navigate(
                            `/booking-details/make-your-own-package-v2/${bookingId}/notes`,
                          )
                        }
                      >
                        NOTES
                      </button>
                    )}

                    <button
                      style={BTN_HISTORY}
                      onClick={() => setShowHistoryModal(true)}
                    >
                      HISTORY
                    </button>
                  </div>
                )}
                {/* Package footer = Hotel (2026-12-03) — old footer, kept for reference:
                <div
                  style={{
                    marginBottom: "10px",
                    display: "flex",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    style={BTN_INFO}
                    onClick={onVoucher}
                    title="Voucher"
                  >
                    VOUCHER
                  </button>

                  {!isCancelled && (
                    <button
                      style={BTN_DANGER}
                      onClick={() => setShowCancel(true)}
                      title="Cancel booking"
                    >
                      CANCEL
                    </button>
                  )}

                  {!showsFinalDocs && !isCancelled && (
                    <button style={BTN_TEAL} onClick={openConfirmModal}>
                      RECONFIRM
                    </button>
                  )}

                  <button
                    style={BTN_SKY}
                    onClick={() => {
                      if (!isConfirmedOrLater) {
                        toast.error(
                          "Agent Reference can only be added once the booking is Confirmed or ReConfirmed.",
                        );
                        return;
                      }
                      openConfirmStatusModal();
                    }}
                  >
                    ADD AGENT REFERENCE
                  </button>

                  <button
                    style={BTN_INDIGO}
                    onClick={() => {
                      if (!isConfirmedOrLater) {
                        toast.error(
                          "Confirmation Number can only be added once the booking is Confirmed or ReConfirmed.",
                        );
                        return;
                      }
                      openConfirmationNoModal();
                    }}
                  >
                    CONFIRMATION NO.
                  </button>

                  <button
                    style={BTN_ORANGE}
                    onClick={resendMailToAgent}
                    disabled={resendingMail}
                  >
                    {resendingMail ? "SENDING..." : "RESEND MAIL TO AGENT"}
                  </button>

                  <button style={BTN_ACCENT} onClick={openRemarkModal}>
                    BOOKING REMARK
                  </button>

                  <button
                    style={BTN_NEUTRAL}
                    onClick={() =>
                      navigate(
                        `/booking-details/make-your-own-package-v2/${bookingId}/notes`,
                      )
                    }
                  >
                    NOTES
                  </button>
                </div>
                */}

                {/* ── Booking Date footer ───────────────────────────── */}
                <div
                  style={{
                    textAlign: "right",
                    fontSize: "0.8rem",
                    color: "#555",
                    paddingBottom: "8px",
                  }}
                >
                  Booking Date : {formatDateTime(details.bookingDate)}
                </div>

                {/* ── Reconfirm Booking Modal ───────────────────────── */}
                <Modal
                  show={showConfirmModal}
                  onHide={() => {
                    if (!confirmingBooking) setShowConfirmModal(false);
                  }}
                  centered
                  backdrop="static"
                  keyboard={false}
                >
                  <Modal.Header
                    closeButton={!confirmingBooking}
                    style={{
                      backgroundColor: "#fff",
                      borderBottom: "2px solid #e9ecef",
                    }}
                  >
                    <Modal.Title className="fw-bold d-flex align-items-center">
                      <FaExclamationCircle className="me-2 text-warning" />
                      <span>Reconfirm Booking</span>
                    </Modal.Title>
                  </Modal.Header>
                  <Modal.Body style={{ padding: "1.5rem" }}>
                    <div className="text-center">
                      <p className="fs-5 mb-3">
                        Are you sure you want to reconfirm the booking?
                      </p>
                      <div className="text-muted small mb-3">
                        <strong>Booking Code:</strong>{" "}
                        {details.bookingCode || "N/A"}
                      </div>
                    </div>
                  </Modal.Body>
                  <Modal.Footer
                    style={{
                      backgroundColor: "#f8f9fa",
                      borderTop: "1px solid #dee2e6",
                    }}
                  >
                    <Button
                      variant="danger"
                      onClick={openRejectModal}
                      disabled={confirmingBooking}
                    >
                      Reject
                    </Button>
                    <Button
                      variant="success"
                      onClick={confirmBooking}
                      disabled={confirmingBooking}
                    >
                      {confirmingBooking ? (
                        <>
                          <Spinner
                            animation="border"
                            size="sm"
                            className="me-2"
                          />
                          Confirming...
                        </>
                      ) : (
                        "Confirm"
                      )}
                    </Button>
                  </Modal.Footer>
                </Modal>

                {/* ── Reject Booking Modal ──────────────────────────── */}
                <Modal
                  show={showRejectModal}
                  onHide={() => {
                    if (!rejectingBooking) setShowRejectModal(false);
                  }}
                  centered
                  backdrop="static"
                  keyboard={false}
                >
                  <Modal.Header
                    closeButton={!rejectingBooking}
                    style={{
                      backgroundColor: "#fff",
                      borderBottom: "2px solid #e9ecef",
                    }}
                  >
                    <Modal.Title className="fw-bold d-flex align-items-center">
                      <FaExclamationCircle className="me-2 text-danger" />
                      <span>Reject Booking</span>
                    </Modal.Title>
                  </Modal.Header>
                  <Modal.Body style={{ padding: "1.5rem" }}>
                    <Form.Group className="mb-3">
                      <Form.Label className="fw-semibold">
                        Rejected By <span className="text-danger">*</span>
                      </Form.Label>
                      <Form.Control
                        type="text"
                        value={rejectedBy}
                        onChange={(e) => {
                          setRejectedBy(e.target.value);
                          if (rejectedByError) setRejectedByError("");
                        }}
                        isInvalid={!!rejectedByError}
                        placeholder="Enter name"
                        disabled={rejectingBooking}
                        autoFocus
                      />
                      <Form.Control.Feedback type="invalid">
                        {rejectedByError}
                      </Form.Control.Feedback>
                    </Form.Group>
                    <Form.Group className="mb-2">
                      <Form.Label className="fw-semibold">
                        Remarks{" "}
                        <span className="text-muted small">(optional)</span>
                      </Form.Label>
                      <Form.Control
                        as="textarea"
                        rows={3}
                        value={rejectionRemarks}
                        onChange={(e) => setRejectionRemarks(e.target.value)}
                        placeholder="Reason for rejection"
                        disabled={rejectingBooking}
                      />
                    </Form.Group>
                  </Modal.Body>
                  <Modal.Footer
                    style={{
                      backgroundColor: "#f8f9fa",
                      borderTop: "1px solid #dee2e6",
                    }}
                  >
                    <Button
                      variant="secondary"
                      onClick={() => setShowRejectModal(false)}
                      disabled={rejectingBooking}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="danger"
                      onClick={rejectBooking}
                      disabled={rejectingBooking}
                    >
                      {rejectingBooking ? (
                        <>
                          <Spinner
                            animation="border"
                            size="sm"
                            className="me-2"
                          />
                          Rejecting...
                        </>
                      ) : (
                        "Reject Booking"
                      )}
                    </Button>
                  </Modal.Footer>
                </Modal>

                {/* ── Agent Reference Modal ─────────────────────────── */}
                <Modal
                  show={showConfirmStatusModal}
                  onHide={() => {
                    if (!updatingConfirmationStatus) {
                      setShowConfirmStatusModal(false);
                      setConfirmAgentLpo("");
                      setConfirmAgentLpoError("");
                    }
                  }}
                  centered
                  backdrop="static"
                  keyboard={false}
                  size="md"
                >
                  <Modal.Header
                    closeButton={!updatingConfirmationStatus}
                    style={{
                      backgroundColor: "#fff",
                      borderBottom: "2px solid #e9ecef",
                    }}
                  >
                    <Modal.Title className="fw-bold d-flex align-items-center">
                      <FaExclamationCircle className="me-2 text-warning" />
                      <span>Update Agent Reference</span>
                    </Modal.Title>
                  </Modal.Header>
                  <Modal.Body style={{ padding: "1.5rem" }}>
                    <div className="text-muted small mb-3">
                      <strong>Booking Code:</strong>{" "}
                      {details.bookingCode || "N/A"}
                    </div>
                    <Form.Group
                      controlId="confirmAgentLpoInput"
                      className="text-start"
                    >
                      <Form.Label className="fw-semibold mb-1">
                        Agent Reference <span className="text-danger">*</span>
                      </Form.Label>
                      <Form.Control
                        type="text"
                        placeholder="Enter Agent Reference"
                        value={confirmAgentLpo}
                        onChange={(e) => {
                          setConfirmAgentLpo(e.target.value);
                          if (confirmAgentLpoError && e.target.value.trim()) {
                            setConfirmAgentLpoError("");
                          }
                        }}
                        isInvalid={!!confirmAgentLpoError}
                        disabled={!!updatingConfirmationStatus}
                      />
                      <Form.Control.Feedback type="invalid">
                        {confirmAgentLpoError}
                      </Form.Control.Feedback>
                    </Form.Group>
                  </Modal.Body>
                  <Modal.Footer
                    style={{
                      backgroundColor: "#f8f9fa",
                      borderTop: "1px solid #dee2e6",
                    }}
                  >
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setShowConfirmStatusModal(false);
                        setConfirmAgentLpo("");
                        setConfirmAgentLpoError("");
                      }}
                      disabled={updatingConfirmationStatus}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      onClick={updateConfirmationStatus}
                      disabled={updatingConfirmationStatus}
                    >
                      {updatingConfirmationStatus ? (
                        <>
                          <Spinner
                            animation="border"
                            size="sm"
                            className="me-2"
                          />
                          Saving...
                        </>
                      ) : (
                        "OK"
                      )}
                    </Button>
                  </Modal.Footer>
                </Modal>

                {/* ── Confirmation Number Modal ─────────────────────── */}
                <Modal
                  show={showConfirmationNoModal}
                  onHide={() => {
                    if (!savingConfirmationNo) {
                      setShowConfirmationNoModal(false);
                      setConfirmationNoError("");
                    }
                  }}
                  centered
                  backdrop="static"
                  keyboard={false}
                  size="md"
                >
                  <Modal.Header
                    closeButton={!savingConfirmationNo}
                    style={{
                      backgroundColor: "#fff",
                      borderBottom: "2px solid #e9ecef",
                    }}
                  >
                    <Modal.Title className="fw-bold">
                      Confirmation Number
                    </Modal.Title>
                  </Modal.Header>
                  <Modal.Body style={{ padding: "1.5rem" }}>
                    <div className="text-muted small mb-3">
                      <strong>Booking Code:</strong>{" "}
                      {details.bookingCode || "N/A"}
                    </div>
                    <Form.Group controlId="confirmationNoInput">
                      <Form.Label className="fw-semibold mb-1">
                        Confirmation Number{" "}
                        <span className="text-danger">*</span>
                      </Form.Label>
                      <Form.Control
                        type="text"
                        placeholder="Enter Confirmation Number"
                        value={confirmationNoInput}
                        onChange={(e) => {
                          setConfirmationNoInput(e.target.value);
                          if (confirmationNoError && e.target.value.trim()) {
                            setConfirmationNoError("");
                          }
                        }}
                        isInvalid={!!confirmationNoError}
                        disabled={savingConfirmationNo}
                      />
                      <Form.Control.Feedback type="invalid">
                        {confirmationNoError}
                      </Form.Control.Feedback>
                    </Form.Group>
                  </Modal.Body>
                  <Modal.Footer
                    style={{
                      backgroundColor: "#f8f9fa",
                      borderTop: "1px solid #dee2e6",
                    }}
                  >
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setShowConfirmationNoModal(false);
                        setConfirmationNoError("");
                      }}
                      disabled={savingConfirmationNo}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      onClick={saveConfirmationNo}
                      disabled={savingConfirmationNo}
                    >
                      {savingConfirmationNo ? (
                        <>
                          <Spinner
                            animation="border"
                            size="sm"
                            className="me-2"
                          />
                          Saving...
                        </>
                      ) : (
                        "Save"
                      )}
                    </Button>
                  </Modal.Footer>
                </Modal>

                {/* ── Booking Remark Modal ──────────────────────────── */}
                <Modal
                  show={showRemarkModal}
                  onHide={() => {
                    if (!savingRemark) setShowRemarkModal(false);
                  }}
                  centered
                  backdrop="static"
                  keyboard={false}
                  size="md"
                >
                  <Modal.Header
                    closeButton={!savingRemark}
                    style={{
                      backgroundColor: "#fff",
                      borderBottom: "2px solid #e9ecef",
                    }}
                  >
                    <Modal.Title className="fw-bold">Booking Remark</Modal.Title>
                  </Modal.Header>
                  <Modal.Body style={{ padding: "1.5rem" }}>
                    <Form.Group controlId="bookingRemarkInput">
                      <Form.Label className="fw-semibold mb-1">Remark</Form.Label>
                      <Form.Control
                        as="textarea"
                        rows={4}
                        placeholder="Enter remark for this booking"
                        value={remarkInput}
                        onChange={(e) => setRemarkInput(e.target.value)}
                        disabled={savingRemark}
                      />
                    </Form.Group>
                  </Modal.Body>
                  <Modal.Footer
                    style={{
                      backgroundColor: "#f8f9fa",
                      borderTop: "1px solid #dee2e6",
                    }}
                  >
                    <Button
                      variant="secondary"
                      onClick={() => setShowRemarkModal(false)}
                      disabled={savingRemark}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      onClick={saveRemark}
                      disabled={savingRemark}
                    >
                      {savingRemark ? (
                        <>
                          <Spinner
                            animation="border"
                            size="sm"
                            className="me-2"
                          />
                          Saving...
                        </>
                      ) : (
                        "Save"
                      )}
                    </Button>
                  </Modal.Footer>
                </Modal>
              </>
            )}
          </Container>
        </main>
      </div>

      {/* Cancel modal */}
      <Modal
        show={showCancel}
        onHide={() => {
          if (!cancelling) setShowCancel(false);
        }}
        centered
        backdrop="static"
        keyboard={false}
      >
        <Modal.Header
          closeButton={!cancelling}
          style={{
            backgroundColor: "#fff",
            borderBottom: "2px solid #e9ecef",
          }}
        >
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
            <div className="text-muted small mb-3">
              <strong>Booking Code:</strong> {details?.bookingCode || "N/A"}
            </div>
            {/* Cancel reason mandatory (2026-12-03) — was:
                <span className="text-muted">(optional)</span> */}
            <Form.Group controlId="cancellationReason">
              <Form.Label className="fw-semibold">
                Cancellation Reason{" "}
                <span className="text-danger">*</span>
              </Form.Label>
              <Form.Control
                as="textarea"
                rows={3}
                placeholder="Add a reason for cancellation"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                disabled={cancelling}
                isInvalid={!cancelReason.trim()}
                required
              />
              <Form.Control.Feedback type="invalid">
                Cancellation reason is required.
              </Form.Control.Feedback>
            </Form.Group>
          </div>
        </Modal.Body>
        <Modal.Footer
          style={{
            backgroundColor: "#f8f9fa",
            borderTop: "1px solid #dee2e6",
          }}
        >
          <Button
            variant="secondary"
            onClick={() => setShowCancel(false)}
            disabled={cancelling}
          >
            No
          </Button>
          <Button
            variant="danger"
            onClick={doCancel}
            // Cancel reason mandatory (2026-12-03) — was: disabled={cancelling}
            disabled={cancelling || !cancelReason.trim()}
          >
            {cancelling ? (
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

      {/* ── Booking History Modal ───────────────────────────────────────
          Package footer = Hotel (2026-12-03): read-only timeline built from
          the loaded detail (no extra API call), ported from the Cab view.
          Only events with a recorded timestamp are listed. */}
      <Modal
        show={showHistoryModal}
        onHide={() => setShowHistoryModal(false)}
        centered
        size="xl"
        scrollable
      >
        <Modal.Header closeButton>
          <Modal.Title
            style={{
              fontSize: "1.05rem",
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
          >
            <FaHistory size={16} />
            <span>
              Booking History
              {details?.bookingCode && (
                <span style={{ opacity: 0.85, fontWeight: 500 }}>
                  {` — ${details.bookingCode}`}
                </span>
              )}
            </span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body
          style={{ backgroundColor: "#f8fafc", padding: "1.25rem 1.5rem" }}
        >
          {bookingHistory.length === 0 ? (
            <div className="text-muted text-center py-4">
              <FaHistory size={26} style={{ opacity: 0.25, marginBottom: 8 }} />
              <div>No history available for this booking.</div>
            </div>
          ) : (
            <div
              style={{
                borderRadius: 10,
                border: "1px solid #e2e8f0",
                boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
                backgroundColor: "#fff",
                overflow: "hidden",
              }}
            >
              <table
                style={{
                  width: "100%",
                  tableLayout: "fixed",
                  borderCollapse: "collapse",
                  fontSize: "0.82rem",
                  marginBottom: 0,
                }}
              >
                <thead>
                  <tr style={{ backgroundColor: "#f1f5f9" }}>
                    {[
                      { label: "S/N", width: "5%" },
                      { label: "Action", width: "17%" },
                      { label: "Performed By", icon: FaUserAlt, width: "13%" },
                      { label: "Location", icon: FaMapMarkerAlt, width: "30%" },
                      { label: "IP Address", icon: FaNetworkWired, width: "14%" },
                      { label: "Date", icon: FaCalendarAlt, width: "11%" },
                      { label: "Time", icon: FaClock, width: "10%" },
                    ].map((col) => (
                      <th
                        key={col.label}
                        style={{
                          width: col.width,
                          padding: "10px 14px",
                          textAlign: "left",
                          textTransform: "uppercase",
                          letterSpacing: "0.03em",
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          color: "#475569",
                          borderBottom: "1px solid #e2e8f0",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {col.icon ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <col.icon size={11} style={{ opacity: 0.7 }} />
                            {col.label}
                          </span>
                        ) : (
                          col.label
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bookingHistory.map((ev, idx) => {
                    const meta =
                      HISTORY_ACTION_META[ev.action] || HISTORY_ACTION_FALLBACK;
                    const ActionIcon = meta.icon;
                    const cell = {
                      padding: "10px 14px",
                      borderBottom: "1px solid #eef2f6",
                    };
                    return (
                      <tr
                        key={`${ev.action}-${idx}`}
                        style={{
                          backgroundColor: idx % 2 === 1 ? "#f8fafc" : "#fff",
                        }}
                      >
                        <td style={{ ...cell, color: "#64748b" }}>{idx + 1}</td>
                        <td style={cell}>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              padding: "3px 10px",
                              borderRadius: 999,
                              backgroundColor: meta.bg,
                              color: meta.fg,
                              fontWeight: 600,
                              fontSize: "0.76rem",
                            }}
                          >
                            <ActionIcon size={10} style={{ flexShrink: 0 }} />
                            {ev.action}
                          </span>
                        </td>
                        <td style={{ ...cell, wordBreak: "break-word" }}>
                          {ev.by || "-"}
                        </td>
                        <td style={{ ...cell, wordBreak: "break-word" }}>
                          {ev.location ? (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "flex-start",
                                gap: 6,
                              }}
                            >
                              <FaMapMarkerAlt
                                size={11}
                                style={{
                                  color: "#c0392b",
                                  marginTop: 2,
                                  flexShrink: 0,
                                }}
                              />
                              <span>{ev.location}</span>
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td style={cell}>
                          {ev.ip ? (
                            <span
                              style={{
                                fontFamily: "'Consolas', 'Courier New', monospace",
                                backgroundColor: "#f1f5f9",
                                color: "#334155",
                                padding: "2px 8px",
                                borderRadius: 4,
                                fontSize: "0.76rem",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {ev.ip}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td style={cell}>{formatHistoryDate(ev.at)}</td>
                        <td style={cell}>{formatHistoryTime(ev.at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer style={{ backgroundColor: "#fff" }}>
          <Button
            variant="secondary"
            onClick={() => setShowHistoryModal(false)}
            style={{
              borderRadius: 6,
              padding: "6px 20px",
              fontWeight: 600,
              fontSize: "0.85rem",
            }}
          >
            Close
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ── Add New Item picker ──────────────────────────────────────────
          Package footer = Hotel (2026-12-03): lists every sub-booking type;
          the chosen type's create flow opens with ?parentBookingCode set so
          the backend chains the child code under this package. */}
      <Modal
        show={showAddItemModal}
        onHide={() => setShowAddItemModal(false)}
        centered
      >
        <Modal.Header closeButton>
          <Modal.Title style={{ fontSize: "1.05rem" }}>Add New Item</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div style={{ marginBottom: "10px", color: "#555" }}>
            Select a booking type to add as a sub-booking of{" "}
            <strong>{addItemParentCode()}</strong>.
          </div>
          <Form>
            {ADD_NEW_ITEM_TYPES.map((t) => (
              <Form.Check
                key={t.key}
                type="radio"
                name="addNewItemType"
                id={`add-item-${t.key}`}
                label={t.label}
                value={t.key}
                checked={selectedAddItemType === t.key}
                onChange={() => setSelectedAddItemType(t.key)}
                style={{ marginBottom: "6px" }}
              />
            ))}
          </Form>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setShowAddItemModal(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submitAddItem}>
            Continue
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Package resend voucher (2026-12-03): the separate Hotel-style "Resend
          Package Booking Voucher to Agent" popup (old plain voucher, Agent
          Email field, Cancel / Send) was removed here — RESEND MAIL TO AGENT now
          opens the preview popup below in resend mode. The old popup is in
          package-resend-popup.patch. */}
      {/* Voucher / PDF preview modal — iframe + send-email */}
      <Modal
        show={showPdfModal}
        onHide={closePdfModal}
        size="xl"
        centered
        scrollable
        backdrop="static"
      >
        <Modal.Header closeButton>
          <Modal.Title style={{ fontSize: "1rem", fontWeight: 700 }}>
            {/* Package footer = Hotel (2026-12-03): names the document shown — was "Voucher". */}
            {pdfDoc.label}
            {details?.bookingCode ? ` — ${details.bookingCode}` : ""}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ padding: 0, height: "80vh" }}>
          {loadingPdf ? (
            <div className="h-100 d-flex flex-column align-items-center justify-content-center">
              <Spinner animation="border" style={{ color: "#c0392b" }} />
              <p className="mt-2 text-muted">Generating {pdfDoc.label}…</p>
            </div>
          ) : pdfUrl ? (
            <iframe
              key={pdfUrl}
              src={`${pdfUrl}#toolbar=0`}
              title={`${pdfDoc.label} PDF`}
              style={{
                width: "100%",
                height: "100%",
                border: "none",
                display: "block",
              }}
            />
          ) : (
            <div className="text-center text-muted py-5">
              Failed to load PDF.
            </div>
          )}
        </Modal.Body>
        <div className="p-3 border-top bg-light">
          <Row className="g-2 align-items-center">
            {/* Package email = previewed doc (2026-12-03): the email box is
                offered for every document again — handleSendMail now sends
                pdfDoc.type, so the backend mails the document on screen. (It
                was briefly Voucher-only under "Package footer = Hotel", when
                the endpoint could only mail the Voucher.) */}
            <Col md={8}>
              <InputGroup>
                <InputGroup.Text>
                  <FaEnvelope />
                </InputGroup.Text>
                <Form.Control
                  type="email"
                  placeholder="recipient@example.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError("");
                  }}
                  isInvalid={!!emailError}
                  // Package resend voucher (2026-12-03): locked while the
                  // agent's email is being filled in, so typing isn't overwritten.
                  disabled={pdfResendMode && loadingPdf}
                />
                <Button
                  variant="primary"
                  onClick={handleSendMail}
                  disabled={sendingMail || !pdfUrl}
                >
                  {sendingMail ? (
                    <>
                      <Spinner size="sm" animation="border" className="me-1" />
                      Sending…
                    </>
                  ) : (
                    <>
                      <FaPaperPlane className="me-1" /> Send Mail
                    </>
                  )}
                </Button>
              </InputGroup>
              {emailError && (
                <div className="text-danger small mt-1">{emailError}</div>
              )}
              {/* Package resend voucher (2026-12-03): the booking mail leaves
                  the voucher out for a cancelled booking, so say so. */}
              {pdfResendMode && isCancelled && (
                <div className="text-muted small mt-1">
                  This booking is cancelled, so the mail is sent without the voucher attachment.
                </div>
              )}
            </Col>
            <Col md={4} className="text-end">
              {pdfUrl && (
                <Button
                  variant="outline-primary"
                  size="sm"
                  onClick={() => window.open(pdfUrl, "_blank")}
                >
                  <FaDownload className="me-1" /> Download
                </Button>
              )}
            </Col>
          </Row>
        </div>
        <Modal.Footer>
          <Button variant="secondary" onClick={closePdfModal}>
            Close
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}

function InfoRow({ label, value }) {
  return (
    <div
      style={{ marginBottom: "6px", display: "flex", alignItems: "flex-start" }}
    >
      <span style={INFO_LABEL}>{label}</span>
      <span style={{ ...INFO_VALUE, marginLeft: "8px" }}>{value ?? "-"}</span>
    </div>
  );
}
