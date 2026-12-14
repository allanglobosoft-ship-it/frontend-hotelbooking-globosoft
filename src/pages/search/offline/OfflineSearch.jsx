import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Card, Form, Row, Col, Button, Spinner } from "react-bootstrap";
import Select from "react-select";
import axiosInstance from "../../../components/AxiosInstance";
import AgentBalanceDisplay from "../../../components/AgentBalanceDisplay";
import { blockSupplierBooking, isSupplierLogin } from "../../../utils/supplierBookingAccess";
import Sidebar from "../../../components/Sidebar";
import TopBar from "../../../components/TopBar";
import AdvertisementCarousel from "../../../components/AdvertisementCarousel";
import AgentCreditBalance from "../../../components/AgentCreditBalance";
import QuotationPdfCard from "../../../components/quotation/QuotationPdfCard";
import { FaSearch, FaEdit } from "react-icons/fa";
import { toast } from "react-hot-toast";
import Swal from "sweetalert2";
import "../../../styles/OfflineSearch.css";

// Import Supplier Components
import OfflineHotel from "./OfflineHotel";
import OfflineActivity from "./OfflineActivity";
import OfflineCab from "./OfflineCab";
import OfflineVisa from "./OfflineVisa";
import OfflineMiscellaneous from "./OfflineMiscellaneous";
import { uaeNowInputValue } from "../../../utils/dateUtils";
import useOperatorLocation from "../../../hooks/useOperatorLocation";

// ─────────────────────────────────────────────
// Guest Selector Components
// ─────────────────────────────────────────────
function GuestCounter({ label, sub, value, min, max, onChange }) {
  return (
    <div className="rgs-counter-row">
      <div className="rgs-counter-info">
        <span className="rgs-counter-title">{label}</span>
        <span className="rgs-counter-sub">{sub}</span>
      </div>
      <div className="rgs-counter">
        <button
          type="button"
          className="rgs-counter-btn"
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
        >
          −
        </button>
        <span className="rgs-counter-val">{value}</span>
        <button
          type="button"
          className="rgs-counter-btn"
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
        >
          +
        </button>
      </div>
    </div>
  );
}

// Same as the hotel search page: children are Age 0–17 (adults 18+), the age
// dropdown runs 0–17 and a new child starts at 5.
const CHILD_MAX_AGE = 17;
const DEFAULT_CHILD_AGE = 5;

function RoomGuestSelector({ value, onChange }) {
  const addRoom = () => onChange([...value, { adults: 1, children: 0, childAges: [], childNames: [] }]);
  const removeRoom = (i) => onChange(value.filter((_, idx) => idx !== i));
  const updateRoom = (i, field, val) => {
    const next = [...value];
    next[i] = { ...next[i], [field]: val };
    onChange(next);
  };
  // Children count changed: one age and one (optional) name per child,
  // keeping what was already entered (`??`, so a chosen age 0 stays 0) —
  // ages as on the hotel search page.
  const setChildren = (i, children) => {
    const next = [...value];
    const ages = next[i].childAges || [];
    const names = next[i].childNames || [];
    next[i] = {
      ...next[i],
      children,
      childAges: Array.from({ length: children }, (_, j) => ages[j] ?? DEFAULT_CHILD_AGE),
      childNames: Array.from({ length: children }, (_, j) => names[j] ?? ""),
    };
    onChange(next);
  };
  const setChildAge = (i, childIdx, age) => {
    const next = [...value];
    const ages = [...(next[i].childAges || [])];
    ages[childIdx] = age;
    next[i] = { ...next[i], childAges: ages };
    onChange(next);
  };
  const setChildName = (i, childIdx, name) => {
    const next = [...value];
    const names = [...(next[i].childNames || [])];
    names[childIdx] = name;
    next[i] = { ...next[i], childNames: names };
    onChange(next);
  };

  return (
    <div className="rgs-wrap">
      {value.map((room, i) => (
        <div key={i} className="rgs-room-card mb-3">
          <div className="d-flex justify-content-between align-items-center mb-2">
            <h6 className="mb-0 fw-bold">Room {i + 1}</h6>
            {value.length > 1 && (
              <Button variant="link" className="text-danger p-0" onClick={() => removeRoom(i)}>
                Remove
              </Button>
            )}
          </div>
          <GuestCounter
            label="Adults"
            sub="Age 18+"
            value={room.adults}
            min={1}
            max={10}
            onChange={(v) => updateRoom(i, "adults", v)}
          />
          <GuestCounter
            label="Children"
            sub="Age 0–17"
            value={room.children}
            min={0}
            max={6}
            onChange={(v) => setChildren(i, v)}
          />
          {/* One block per child: name (optional) beside the age, like the
              hotel search page's age picker with the name in front of it. */}
          {room.children > 0 && (
            <div className="rgs-child-ages">
              <span className="rgs-child-ages-label">Children — name &amp; age</span>
              <div className="rgs-child-ages-row">
                {Array.from({ length: room.children }).map((_, idx) => (
                  <div key={idx} className="rgs-child-age-select">
                    <label className="rgs-child-age-label">Child {idx + 1}</label>
                    <div className="offline-child-row">
                      <Form.Control
                        size="sm"
                        type="text"
                        maxLength={100}
                        value={room.childNames?.[idx] ?? ""}
                        onChange={(e) => setChildName(i, idx, e.target.value)}
                        placeholder="Name (optional)"
                        className="offline-child-name"
                        aria-label={`Room ${i + 1}, child ${idx + 1} name`}
                      />
                      <Form.Select
                        size="sm"
                        value={room.childAges?.[idx] ?? DEFAULT_CHILD_AGE}
                        onChange={(e) => setChildAge(i, idx, parseInt(e.target.value, 10))}
                        className="rgs-age-dropdown"
                        aria-label={`Room ${i + 1}, child ${idx + 1} age`}
                      >
                        {Array.from({ length: CHILD_MAX_AGE + 1 }).map((__, age) => (
                          <option key={age} value={age}>
                            {age} {age === 1 ? "yr" : "yrs"}
                          </option>
                        ))}
                      </Form.Select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ))}
      <Button variant="outline-primary" size="sm" onClick={addRoom}>+ Add Another Room</Button>
    </div>
  );
}

// Booking Done By / Currency sit on the card's last row, and
// .search-card-premium has overflow: hidden, so their option lists are
// rendered on document.body (menuPortalTarget) instead of being clipped.
// A portaled menu is outside .react-select-premium, so the menu look from
// OfflineSearch.css is repeated here.
const portalSelectStyles = {
  menuPortal: (base) => ({ ...base, zIndex: 9999 }),
  menu: (base) => ({
    ...base,
    borderRadius: 12,
    overflow: "hidden",
    boxShadow: "0 10px 25px rgba(0,0,0,0.1)",
  }),
};

// Supplier-type tabs. A line-table row's supplierType is "HOTEL", "ACTIVITY",
// "CAB", "VISA" or "Miscellaneous" — tabForEntry maps it to its tab.
const SUPPLIER_TABS = ["Hotel", "Activity", "Cab", "Visa", "Miscellaneous"];
const tabForEntry = (entry) =>
  SUPPLIER_TABS.find(
    (tab) => tab.toLowerCase() === String(entry?.supplierType || "").toLowerCase()
  ) || null;

// Money in the line table and the totals box. Line amounts come from the
// server with 2 decimals; they are added up as whole cents so the totals are
// exact (adding the decimals directly can drift: 0.1 + 0.2 = 0.30000000000000004).
const toCents = (value) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const centsToText = (cents) => (cents / 100).toFixed(2);
// "132865.2" → "132865.20"; blank stays blank.
const formatMoney = (value) =>
  Number.isFinite(parseFloat(value)) ? centsToText(toCents(value)) : "";

// The working behind a line's Sub Total, shown under it — the server's
// formula (OfflineLineAmounts): selling price × quantity, and × nights for a
// hotel (a stay with no nights counts as 1). Blank when a figure is missing.
const subTotalWorking = (entry) => {
  // An activity with its own child price (Travellers picker):
  // "300.00 × 2 adults + 150.00 × 1 child".
  const kids = parseInt(entry.activityChildren, 10) || 0;
  if (tabForEntry(entry) === "Activity" && kids > 0 && formatMoney(entry.childSellingPrice)) {
    const adults = parseInt(entry.activityAdults, 10) || 0;
    const parts = [];
    if (adults > 0 && formatMoney(entry.adultSellingPrice)) {
      parts.push(`${formatMoney(entry.adultSellingPrice)} × ${adults} adult${adults === 1 ? "" : "s"}`);
    }
    parts.push(`${formatMoney(entry.childSellingPrice)} × ${kids} child${kids === 1 ? "" : "ren"}`);
    return parts.join(" + ");
  }
  const price = formatMoney(entry.sellingPrice);
  const qty = parseFloat(entry.quantity);
  if (!price || !Number.isFinite(qty)) return "";
  if (tabForEntry(entry) === "Hotel") {
    const nights = Math.max(1, parseInt(entry.noOfNights, 10) || 1);
    return `${price} × ${qty} room${qty === 1 ? "" : "s"} × ${nights} night${nights === 1 ? "" : "s"}`;
  }
  return `${price} × ${qty}`;
};

const OfflineSearch = () => {
  // Agent logins book under themselves — the backend forces the booking to
  // the logged-in agent, so the manual Agent picker is hidden and the
  // agent-required validation is skipped. currentActiveRole isn't set for
  // single-role logins, so fall back to userRole; admin/super-admin/staff
  // keep the picker exactly as before.
  const activeRole = (sessionStorage.getItem("currentActiveRole") || "")
    .trim()
    .toUpperCase();
  const storedRoles = (sessionStorage.getItem("userRole") || "").toUpperCase();
  const isAgentRole = activeRole
    ? activeRole === "AGENT"
    : storedRoles.includes("AGENT") && !storedRoles.includes("ADMIN");

  // A Supplier login has no agent: the picker is hidden and the entry is
  // kept without one, instead of falling back to agent 1.
  const isSupplier = isSupplierLogin();

  const [formData, setFormData] = useState({
    agentId: null,
    refNo: "",
    searchGuest: "",
    customerName: "",
    invoiceNo: "",
    contactNo: "",
    bookingDoneBy: null,
    currency: null,
  });

  const [agents, setAgents] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [currencies, setCurrencies] = useState([]);
  const [isLoadingAgents, setIsLoadingAgents] = useState(false);
  const [isLoadingEmployees, setIsLoadingEmployees] = useState(false);
  const [isLoadingCurrencies, setIsLoadingCurrencies] = useState(false);
  // "Booking Done On Behalf Of Agent Staff" (optional), as on the hotel
  // search page: the sub-users of the booking's agent. Empty until an agent
  // is known; the dropdown is hidden while the agent has no sub-users.
  const [agentStaffOptions, setAgentStaffOptions] = useState([]);
  const [selectedAgentStaff, setSelectedAgentStaff] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [commonOrderNote, setCommonOrderNote] = useState("");
  // Submit makes the booking On Request; staff must confirm it before this
  // deadline (UAE time) or it is cancelled automatically.
  const [cancellationDeadline, setCancellationDeadline] = useState("");
  const [deadlineError, setDeadlineError] = useState("");
  const navigate = useNavigate();
  // Booking History "Location" of the Submit, as hotel bookings record it.
  const operatorLocation = useOperatorLocation();

  // Guest state
  const [rooms, setRooms] = useState([{ adults: 1, children: 0, childAges: [], childNames: [] }]);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [errors, setErrors] = useState({});

  // Supplier Section State
  const [mainBasicId, setMainBasicId] = useState(null);
  const [savedInvoiceNo, setSavedInvoiceNo] = useState("");
  // Once the basic booking is created the top criteria form collapses into a
  // sticky summary strip. "Modify Search" flips this true to re-expand it.
  const [isEditingSearch, setIsEditingSearch] = useState(false);
  const [activeSupplier, setActiveSupplier] = useState("Hotel");
  const [supplierEntries, setSupplierEntries] = useState([]);
  const resultsRef = useRef(null);

  // After the form is submitted and the supplier section appears, jump the
  // viewport down a bit so the operator sees the supplier tabs without
  // having to scroll past the form.
  useEffect(() => {
    if (!mainBasicId) return;
    const id = window.setTimeout(() => {
      if (resultsRef.current) {
        resultsRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 50);
    return () => window.clearTimeout(id);
  }, [mainBasicId]);
  const fetchNextInvoiceNumber = async () => {
    try {
      const response = await axiosInstance.get("/api/v1/offline-booking/next-invoice-number");
      if (response.data) {
        setFormData((prev) => ({
          ...prev,
          invoiceNo: response.data,
        }));
      }
    } catch (error) {
      console.error("Error fetching next invoice number:", error);
    }
  };

  // ─────────────────────────────────────────────
  // API: Fetch Agents (Searchable)
  // ─────────────────────────────────────────────
  const fetchAgents = async (searchTerm = "") => {
    setIsLoadingAgents(true);
    try {
      const response = await axiosInstance.get(`/api/agent?page=0&limit=100&activeOnly=true&search=${searchTerm}`);
      const options = (response.data || []).map((agent) => ({
        value: agent.id,
        label: agent.companyName,
      }));
      setAgents(options);
    } catch (error) {
      console.error("Error fetching agents:", error);
      toast.error("Failed to load agents");
    } finally {
      setIsLoadingAgents(false);
    }
  };

  // ─────────────────────────────────────────────
  // API: Fetch Employees
  // ─────────────────────────────────────────────
  const fetchEmployees = async () => {
    setIsLoadingEmployees(true);
    try {
      const response = await axiosInstance.get("/api/employee?page=0&limit=1000");
      const options = (response.data || []).map((emp) => ({
        value: emp.employeeId,
        label: emp.firstName,
      }));
      setEmployees(options);
    } catch (error) {
      console.error("Error fetching employees:", error);
    } finally {
      setIsLoadingEmployees(false);
    }
  };

  // ─────────────────────────────────────────────
  // API: Fetch Currencies
  // ─────────────────────────────────────────────
  const fetchCurrencies = async () => {
    setIsLoadingCurrencies(true);
    try {
      const response = await axiosInstance.get("/api/currency?page=0&limit=100");
      const options = (response.data || []).map((curr) => ({
        value: curr.currencyId,
        label: `${curr.currencyCode} - ${curr.name}`,
      }));
      setCurrencies(options);
    } catch (error) {
      console.error("Error fetching currencies:", error);
    } finally {
      setIsLoadingCurrencies(false);
    }
  };

  useEffect(() => {
    if (!isSupplier) fetchAgents();
    fetchEmployees();
    fetchCurrencies();
    fetchNextInvoiceNumber();
  }, []);

  // ─────────────────────────────────────────────
  // API: Fetch the agent's staff (sub-users)
  // ─────────────────────────────────────────────
  // Admin / staff: the sub-users of the agent picked in Search Agent.
  // Agent logins (no picker): their own sub-users — /my-sub-users is scoped
  // to the logged-in agent by the backend. A change of agent drops the
  // picked staff, since staff belong to one agent.
  const pickedAgentId = formData.agentId?.value || null;
  useEffect(() => {
    setSelectedAgentStaff(null);
    if (!isAgentRole && !pickedAgentId) {
      setAgentStaffOptions([]);
      return;
    }
    let cancelled = false;
    const url = isAgentRole
      ? "/api/sub-user/my-sub-users"
      : `/api/sub-user/by-agent/${pickedAgentId}`;
    axiosInstance
      .get(url)
      .then((res) => {
        if (!cancelled) setAgentStaffOptions(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => {
        if (!cancelled) setAgentStaffOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isAgentRole, pickedAgentId]);

  // react-select options, built once per fetched list (same labels as the
  // hotel search page).
  const agentStaffSelectOptions = useMemo(
    () =>
      agentStaffOptions.map((s) => ({
        value: s.id,
        label:
          s.agentName ||
          [s.firstName, s.lastName].filter(Boolean).join(" ").trim() ||
          `Sub-user #${s.id}`,
      })),
    [agentStaffOptions],
  );

  // ─────────────────────────────────────────────
  // Validation & Helpers
  // ─────────────────────────────────────────────
  const validateForm = () => {
    const newErrors = {};
    if (!isAgentRole && !isSupplier && !formData.agentId) newErrors.agentId = "Agent is required";
    if (!formData.refNo.trim()) newErrors.refNo = "Agent Reference No is required";
    if (!formData.customerName.trim()) newErrors.customerName = "Passenger Name is required";
    // Passenger Contact No is optional (sent as "" when left blank).
    if (!formData.bookingDoneBy) newErrors.bookingDoneBy = "Booking Done By is required";
    if (!formData.currency) newErrors.currency = "Currency is required";
    return newErrors;
  };

  // ─────────────────────────────────────────────
  // Handlers
  // ─────────────────────────────────────────────
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => { const { [name]: _, ...rest } = prev; return rest; });
  };

  const handleSelectChange = (name, selectedOption) => {
    setFormData((prev) => ({ ...prev, [name]: selectedOption }));
    if (errors[name]) setErrors((prev) => { const { [name]: _, ...rest } = prev; return rest; });
  };

  // dd-mm-yyyy for the Quotation PDF card (fork feature). HBS dropped this
  // helper from its own submit payload, but the quotation rows still use it.
  const formatDate = (dateString) => {
    if (!dateString) return "";
    const [year, month, day] = dateString.split("-");
    return `${day}-${month}-${year}`;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const formErrors = validateForm();
    if (Object.keys(formErrors).length > 0) {
      setErrors(formErrors);
      return;
    }

    setIsSubmitting(true);

    const payload = {
      supplierMainBasicId: "0",
      agentId: isSupplier ? null : formData.agentId?.value || "1",
      customerName: formData.customerName,
      trn: "",
      refNo: formData.refNo,
      // Every child's age, room by room ([] when there are no children).
      // This used to send a "0" placeholder whatever the guests were.
      childAge: rooms.flatMap((r) =>
        Array.from({ length: r.children }, (_, j) => r.childAges?.[j] ?? DEFAULT_CHILD_AGE)
      ),
      // Each child's name, in the same order as childAge ("" when not typed).
      childNames: rooms.flatMap((r) =>
        Array.from({ length: r.children }, (_, j) => String(r.childNames?.[j] ?? "").trim())
      ),
      // The rooms as set here, so the Booking Details page can show the
      // room count and each room's guests (only the totals were saved before).
      rooms: rooms.map((r) => ({
        adults: r.adults,
        children: r.children,
        childAges: Array.from({ length: r.children }, (_, j) => r.childAges?.[j] ?? DEFAULT_CHILD_AGE),
        childNames: Array.from({ length: r.children }, (_, j) => String(r.childNames?.[j] ?? "").trim()),
      })),
      adult: String(rooms.reduce((acc, r) => acc + r.adults, 0)),
      child: String(rooms.reduce((acc, r) => acc + r.children, 0)),
      invoiceNumber: formData.invoiceNo,
      isDeleted: false,
      contactNo: formData.contactNo,
      employeeId: formData.bookingDoneBy?.value || "1",
      currency: formData.currency?.label?.split(" - ")[0] || "AED",
      // Booking Done On Behalf Of Agent Staff — the picked sub-user's id, or
      // null when none was picked. The backend checks it belongs to the
      // booking's agent and stores its name.
      agentStaffId: selectedAgentStaff?.value ?? null,
    };

    try {
      const response = await axiosInstance.post(
        "/api/v1/offline-booking/supplier-main-basic/save",
        payload
      );

      if (response.data && response.data !== 0) {
        toast.success("basic supplier details added successfully");
        setMainBasicId(response.data); // Store the returned ID
        setSavedInvoiceNo(formData.invoiceNo); // Keep the invoice number used for this booking
        setIsEditingSearch(false); // collapse the criteria form into the summary strip
        fetchNextInvoiceNumber(); // Get the next one for the next possible booking
        setErrors({});
      } else {
        toast.error("Failed to add supplier details");
      }
    } catch (error) {
      console.error("Error saving offline booking:", error);
      toast.error("An error occurred while saving");
    } finally {
      setIsSubmitting(false);
    }
  };

  const fetchSupplierEntries = async () => {
    if (!mainBasicId || !savedInvoiceNo) return;
    try {
      const res = await axiosInstance.get(`/api/v1/offline-booking/list/${savedInvoiceNo}/${mainBasicId}`);
      setSupplierEntries(res.data || []);
    } catch (err) {
      console.error("Error fetching supplier entries:", err);
    }
  };

  useEffect(() => {
    if (mainBasicId && savedInvoiceNo) {
      fetchSupplierEntries();
    }
  }, [mainBasicId, savedInvoiceNo]);

  const handleAddEntry = () => {
    fetchSupplierEntries();
  };

  // Edit button in the line table: the row's supplier tab opens with the
  // line loaded into its form, which saves it back under the line's own id
  // instead of adding a new line. Miscellaneous fills from the table row;
  // Hotel / Activity / Cab / Visa load the saved line from the server
  // (GET /api/v1/offline-booking/line/{id}), as the row doesn't hold every field.
  const [editingEntry, setEditingEntry] = useState(null);

  // A new basic booking (Modify Search → ADD) starts with no line being edited.
  useEffect(() => {
    setEditingEntry(null);
  }, [mainBasicId]);

  const canEditEntry = (entry) => {
    const tab = tabForEntry(entry);
    if (!tab) return false;
    // Miscellaneous saves under the row's miscellaneousId; a backend that
    // doesn't send it gets no button, so a save can't add a duplicate line.
    if (tab === "Miscellaneous") return Boolean(entry.miscellaneousId);
    return true;
  };

  const handleEditEntry = (entry) => {
    const tab = tabForEntry(entry);
    if (!tab) return;
    setActiveSupplier(tab);
    setEditingEntry(entry);
    if (resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleEntrySaved = () => {
    setEditingEntry(null);
    handleAddEntry();
  };

  // Trash button in the line table: soft-deletes the line on the server
  // (DELETE /api/v1/offline-booking/line/{id}), then reloads the table so
  // the totals below follow.
  const [deletingLineId, setDeletingLineId] = useState(null);

  const handleDeleteEntry = async (entry) => {
    const result = await Swal.fire({
      title: "Delete this item?",
      text: `${entry.supplierType || "Item"}${entry.description ? ` – ${entry.description}` : ""}`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#d33",
      cancelButtonColor: "#3085d6",
      confirmButtonText: "Yes, delete it!",
    });
    if (!result.isConfirmed) return;

    setDeletingLineId(entry.id);
    try {
      await axiosInstance.delete(`/api/v1/offline-booking/line/${entry.id}`);
      toast.success("Item deleted");
      if (editingEntry && editingEntry.id === entry.id) setEditingEntry(null);
      await fetchSupplierEntries();
    } catch (error) {
      console.error("Error deleting offline booking line:", error);
      toast.error(error.response?.data?.message || "Failed to delete item");
    } finally {
      setDeletingLineId(null);
    }
  };

  // Totals box + final submit: quantity and the exact sum of the line sub
  // totals (grand total = sub total; there is nothing on top of the lines).
  const totalQuantity = supplierEntries.reduce((sum, entry) => sum + (parseFloat(entry.quantity) || 0), 0);
  const subTotalText = centsToText(supplierEntries.reduce((sum, entry) => sum + toCents(entry.subTotal), 0));

  const handleFinalSubmit = async () => {
    // Supplier logins stop here: the booking is never submitted.
    if (blockSupplierBooking()) return;
    if (!mainBasicId) {
      toast.error("Please add basic details first");
      return;
    }
    if (supplierEntries.length === 0) {
      toast.error("Please add at least one supplier entry");
      return;
    }
    // Same-format strings ("yyyy-MM-ddTHH:mm") compare in time order.
    if (!cancellationDeadline) {
      setDeadlineError("Cancellation deadline is required");
      return;
    }
    if (cancellationDeadline <= uaeNowInputValue()) {
      setDeadlineError("Cancellation deadline must be later than the current UAE time");
      return;
    }

    try {
      setIsSubmitting(true);

      const payload = {
        totalQuantity: String(totalQuantity),
        subTotal: subTotalText,
        grandTotal: subTotalText, // Assuming grandTotal is same as subTotal for now
        commonOrderNote: commonOrderNote,
        invoiceNumber: savedInvoiceNo,
        cancellationDeadline,
        // Booking History: where it was submitted from (the server adds the IP).
        bookingLocation: operatorLocation,
      };

      const response = await axiosInstance.post(`/api/v1/offline-booking/final-submit`, payload);
      if (response.status === 200) {
        toast.success("Booking submitted — it is On Request until it is confirmed");
        navigate("/booking-details/offline-booking-list");
      }
    } catch (error) {
      console.error("Error final submitting:", error);
      const message = error.response?.data?.message;
      if (message && /deadline/i.test(message)) setDeadlineError(message);
      toast.error(message || "Failed to submit booking");
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderSupplierForm = () => {
    const commonProps = {
      mainBasicId,
      invoiceNo: savedInvoiceNo,
      onAdd: handleEntrySaved,
      // Only the open tab's form renders; it gets the line being edited
      // when that line belongs to its tab.
      editingEntry: editingEntry && tabForEntry(editingEntry) === activeSupplier ? editingEntry : null,
      onCancelEdit: () => setEditingEntry(null),
    };
    switch (activeSupplier) {
      case "Hotel":
        return <OfflineHotel {...commonProps} />;
      case "Activity":
        return <OfflineActivity {...commonProps} />;
      case "Cab":
        return <OfflineCab {...commonProps} />;
      case "Visa":
        return <OfflineVisa {...commonProps} />;
      case "Miscellaneous":
        return <OfflineMiscellaneous {...commonProps} />;
      default:
        return null;
    }
  };

  // Debounce for agent search
  const debounce = (func, wait) => {
    let timeout;
    return (...args) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => func(...args), wait);
    };
  };

  const debouncedFetchAgents = useCallback(
    debounce((inputValue) => fetchAgents(inputValue), 500),
    []
  );

  // Once the basic booking record exists the criteria form collapses into the
  // sticky summary strip (the supplier-entries panel below stays visible),
  // unless the user chose to modify the criteria.
  const collapseSearch = !!mainBasicId && !isEditingSearch;

  // ── Quotation PDF ─────────────────────────────────────────────────────
  // Quotes exactly what the summary table and totals below show: one price
  // line per supplier entry at its Sub Total (selling price, tax included)
  // and the Grand Total. Amounts are in AED, as every supplier form states.
  const buildOfflineQuotationPayload = () => {
    if (!mainBasicId || supplierEntries.length === 0) return null;
    const adults = rooms.reduce((a, r) => a + r.adults, 0);
    const children = rooms.reduce((a, r) => a + r.children, 0);
    const grandTotal = supplierEntries.reduce(
      (sum, entry) => sum + (parseFloat(entry.subTotal) || 0),
      0,
    );
    const serviceTypes = Array.from(
      new Set(supplierEntries.map((entry) => entry.supplierType).filter(Boolean)),
    );
    return {
      bookingType: "OFFLINE",
      agentId: Number(formData.agentId?.value) || null,
      currency: "AED",
      serviceName: "Offline Booking",
      serviceSubtitle: serviceTypes.length
        ? `Services: ${serviceTypes.join(", ")}`
        : "",
      customerName: formData.customerName || null,
      customerMobile: formData.contactNo || null,
      details: [
        { label: "Check-in", value: formatDate(formData.checkIn) },
        { label: "Check-out", value: formatDate(formData.checkOut) },
        {
          label: "Guests",
          value: `${adults} Adult${adults === 1 ? "" : "s"}${
            children ? `, ${children} Child${children === 1 ? "" : "ren"}` : ""
          }`,
        },
        { label: "Rooms", value: String(rooms.length) },
        { label: "Reference No.", value: formData.refNo || "" },
      ],
      priceItems: supplierEntries.map((entry) => ({
        description: [entry.supplierType, entry.hotelName]
          .filter(Boolean)
          .join(" - "),
        details: [entry.description, entry.quantity ? `Qty: ${entry.quantity}` : ""]
          .filter(Boolean)
          .join("\n"),
        amount: parseFloat(entry.subTotal) || 0,
      })),
      totalAmount: grandTotal,
    };
  };

  return (
    <div className="min-vh-100 bg-light d-flex flex-column">
      <TopBar />
      <div className="d-flex flex-grow-1">
        <Sidebar />
        <main className="flex-grow-1 offline-search-container hs-page">
          {/* ── Search Card + Ads ── */}
          <div className="d-flex gap-3 align-items-start mb-4 hs-search-ads-row">
            <div className="flex-grow-1" style={{ minWidth: 0 }}>
          <Card className="search-card-premium animate-fade-in-up">
            <Card.Body className="p-2">
              {/* ── Collapsed sticky summary strip ──
                  Shown once the basic booking exists. "Modify Search"
                  re-expands the criteria form by flipping isEditingSearch. */}
              {collapseSearch && (
                <div className="hs-summary-bar">
                  <div className="hs-summary-chips">
                    {formData.customerName && (
                      <span className="hs-summary-chip hs-summary-chip-main">
                        {formData.customerName}
                      </span>
                    )}
                    <span className="hs-summary-chip">
                      {rooms.reduce((a, r) => a + r.adults, 0)} adults
                      {rooms.reduce((a, r) => a + r.children, 0)
                        ? `, ${rooms.reduce((a, r) => a + r.children, 0)} child`
                        : ""}{" "}
                      · {rooms.length} room{rooms.length > 1 ? "s" : ""}
                    </span>
                    {savedInvoiceNo && (
                      <span className="hs-summary-chip">Inv {savedInvoiceNo}</span>
                    )}
                  </div>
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
                </div>
              )}

              {!collapseSearch && (
              <div className="hs-form-expand">
              <div className="mb-3 d-flex justify-content-between align-items-start flex-wrap gap-2">
                <div>
                  <h3 className="card-title-modern">Offline Booking</h3>
                  <p className="text-muted small">Search and add criteria for offline bookings</p>
                </div>
                {/* Agent logins see their available credit balance at the
                    right end of the heading row (renders nothing for other
                    roles). */}
                <AgentCreditBalance />
              </div>

              <Form onSubmit={handleSubmit}>
                <div className="mb-2">
                  {/* <h6 className="fw-bold text-primary mb-3">Search Criteria</h6> */}
                  <Row className="g-4">
                    {/* Search Agent */}
                    {!isAgentRole && !isSupplier && (
                    <Col lg={3}>
                      <Form.Group>
                        <Form.Label className="form-label-modern">Search Agent <span className="text-danger">*</span></Form.Label>
                        <Select
                          className={`react-select-premium ${errors.agentId ? "is-invalid-select" : ""}`}
                          classNamePrefix="react-select"
                          options={agents}
                          value={formData.agentId}
                          onChange={(opt) => handleSelectChange("agentId", opt)}
                          onInputChange={(val) => debouncedFetchAgents(val)}
                          isLoading={isLoadingAgents}
                          placeholder="Select Agent..."
                          isSearchable
                          isClearable
                          menuPortalTarget={document.body}
                          menuPosition="fixed"
                          styles={{
                            menuPortal: (base) => ({ ...base, zIndex: 9999 }),
                          }}
                        />
                        {errors.agentId && <div className="text-danger small mt-1">{errors.agentId}</div>}
                        <AgentBalanceDisplay agentId={formData.agentId?.value} />
                      </Form.Group>
                    </Col>
                    )}

                    {/* Agent Reference No (saved as refNo) */}
                    <Col lg={3}>
                      <Form.Group>
                        <Form.Label className="form-label-modern">Agent Reference No <span className="text-danger">*</span></Form.Label>
                        <Form.Control
                          type="text"
                          className={`form-control-premium ${errors.refNo ? "is-invalid" : ""}`}
                          name="refNo"
                          value={formData.refNo}
                          onChange={handleInputChange}
                          placeholder="Agent Reference No"
                        />
                        {errors.refNo && <div className="text-danger small mt-1">{errors.refNo}</div>}
                      </Form.Group>
                    </Col>

                     {/* Search Guest – Rooms & Guests selector */}
                  <Col lg={3} md={6}>
                    <Form.Group>
                      <Form.Label className="form-label-modern">Search Guest</Form.Label>
                      <Button
                        variant="outline-primary"
                        className="w-100 text-start rooms-summary-btn-modern"
                        type="button"
                        onClick={() => setRoomsOpen((o) => !o)}
                      >
                        {rooms.reduce((a, r) => a + r.adults, 0)} adult{rooms.reduce((a, r) => a + r.adults, 0) !== 1 ? "s" : ""}
                        {rooms.reduce((a, r) => a + r.children, 0) > 0
                          ? `, ${rooms.reduce((a, r) => a + r.children, 0)} child`
                          : ""}{" "}
                        · {rooms.length} room{rooms.length > 1 ? "s" : ""}
                        <span className="float-end">{roomsOpen ? "▴" : "▾"}</span>
                      </Button>
                    </Form.Group>
                  </Col>

                  {/* Passenger Name (lead guest) */}
                  <Col lg={3} md={6}>
                    <Form.Group>
                      <Form.Label className="form-label-modern">Passenger Name <span className="text-danger">*</span></Form.Label>
                      <Form.Control
                        type="text"
                        className={`form-control-premium ${errors.customerName ? "is-invalid" : ""}`}
                        name="customerName"
                        value={formData.customerName}
                        onChange={handleInputChange}
                        placeholder="Passenger Name"
                      />
                      {errors.customerName && <div className="text-danger small mt-1">{errors.customerName}</div>}
                    </Form.Group>
                  </Col>

                  </Row>

                {roomsOpen && (
                  <Row className="g-3 mt-3">
                    <Col md={12}>
                      <RoomGuestSelector value={rooms} onChange={setRooms} />
                    </Col>
                  </Row>
                )}
                </div>

                <Row className="g-4 mb-5">
                   {/* Invoice No */}
                  <Col lg={3} md={6}>
                    <Form.Group>
                      <Form.Label className="form-label-modern">Invoice No</Form.Label>
                      <Form.Control
                        type="text"
                        className="form-control-premium"
                        name="invoiceNo"
                        value={formData.invoiceNo}
                        onChange={handleInputChange}
                        placeholder="Invoice No"
                        readOnly
                      />
                    </Form.Group>
                  </Col>

                  {/* Passenger Contact No (optional) */}
                  <Col lg={3} md={6}>
                    <Form.Group>
                      <Form.Label className="form-label-modern">Passenger Contact No</Form.Label>
                      <Form.Control
                        type="text"
                        className="form-control-premium"
                        name="contactNo"
                        value={formData.contactNo}
                        onChange={handleInputChange}
                        placeholder="Passenger Contact Number"
                      />
                    </Form.Group>
                  </Col>

                  {/* Booking Done By */}
                  <Col lg={3} md={6}>
                    <Form.Group>
                      <Form.Label className="form-label-modern">Booking Done By <span className="text-danger">*</span></Form.Label>
                      <Select
                        className={`react-select-premium ${errors.bookingDoneBy ? "is-invalid-select" : ""}`}
                        classNamePrefix="react-select"
                        options={employees}
                        value={formData.bookingDoneBy}
                        onChange={(opt) => handleSelectChange("bookingDoneBy", opt)}
                        isLoading={isLoadingEmployees}
                        placeholder="Select Employee..."
                        isSearchable
                        menuPortalTarget={document.body}
                        styles={portalSelectStyles}
                      />
                      {errors.bookingDoneBy && <div className="text-danger small mt-1">{errors.bookingDoneBy}</div>}
                    </Form.Group>
                  </Col>

                  {/* Currency */}
                  <Col lg={3} md={6}>
                    <Form.Group>
                      <Form.Label className="form-label-modern">Currency <span className="text-danger">*</span></Form.Label>
                      <Select
                        className={`react-select-premium ${errors.currency ? "is-invalid-select" : ""}`}
                        classNamePrefix="react-select"
                        options={currencies}
                        value={formData.currency}
                        onChange={(opt) => handleSelectChange("currency", opt)}
                        isLoading={isLoadingCurrencies}
                        placeholder="Select Currency..."
                        isSearchable
                        menuPortalTarget={document.body}
                        styles={portalSelectStyles}
                      />
                      {errors.currency && <div className="text-danger small mt-1">{errors.currency}</div>}
                    </Form.Group>
                  </Col>

                  {/* Booking Done On Behalf Of Agent Staff (optional) — copied
                      from the hotel search page, labelled "Contact Person"
                      here. Hidden while the agent has no sub-users. */}
                  {agentStaffOptions.length > 0 && (
                    <Col lg={3} md={6}>
                      <Form.Group>
                        <Form.Label className="form-label-modern">
                          Contact Person{" "}
                          <span className="text-muted small">(Optional)</span>
                        </Form.Label>
                        <Select
                          className="react-select-premium"
                          classNamePrefix="react-select"
                          options={agentStaffSelectOptions}
                          value={selectedAgentStaff}
                          onChange={(opt) => setSelectedAgentStaff(opt)}
                          placeholder="Select agent staff"
                          isSearchable
                          isClearable
                          menuPortalTarget={document.body}
                          styles={portalSelectStyles}
                        />
                      </Form.Group>
                    </Col>
                  )}
                </Row>

                <div className="d-flex justify-content-center pt-0">
                  <Button
                    type="submit"
                    className="btn-add-premium d-flex align-items-center gap-2"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <Spinner animation="border" size="sm" />
                        Processing...
                      </>
                    ) : (
                      "Add"
                    )}
                  </Button>
                </div>
              </Form>
              </div>
              )}

              {/* Dynamic Supplier Section */}
              {mainBasicId && (
                <div ref={resultsRef} className="mt-3 pt-2 border-top animate-fade-in">
                  <div className="supplier-tabs-container">
                    <Row>
                      <Col lg={2} md={3} className="border-end">
                        <div className="supplier-sidebar">
                          <h6 className="supplier-sidebar-title">SUPPLIER TYPES</h6>
                          <div className="supplier-nav-list">
                            {SUPPLIER_TABS.map((type) => (
                              <button
                                key={type}
                                type="button"
                                className={`supplier-nav-item ${activeSupplier === type ? "active" : ""}`}
                                onClick={() => {
                                  setActiveSupplier(type);
                                  // Leaving the edited line's tab drops the unsaved edit.
                                  if (editingEntry && tabForEntry(editingEntry) !== type) setEditingEntry(null);
                                }}
                              >
                                <span className="chevron-icon">
                                  {activeSupplier === type ? "▾" : "▸"}
                                </span>
                                {type}
                              </button>
                            ))}
                          </div>
                        </div>
                      </Col>
                      <Col lg={10} md={9}>
                        <div className="supplier-form-wrapper px-3">
                          {renderSupplierForm()}
                        </div>
                      </Col>
                    </Row>
                  </div>

                  {/* Summary Table */}
                  <div className="mt-3">
                    <div className="table-responsive summary-table-container">
                      <table className="table table-hover align-middle summary-table-modern">
                        <thead>
                          <tr>
                            <th>S.N</th>
                            <th>Supplier Type</th>
                            <th>Description</th>
                            <th>Qty</th>
                            <th>Unit Price</th>
                            <th>Additional Markup (%)</th>
                            <th>Additional Markup Amount</th>
                            <th>Selling Price</th>
                            <th>Sub Total</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {supplierEntries.length > 0 ? (
                            supplierEntries.map((entry, idx) => (
                              <tr
                                key={idx}
                                className={editingEntry && editingEntry.id === entry.id ? "table-active" : ""}
                              >
                                <td>{idx + 1}</td>
                                <td>{entry.supplierType}</td>
                                <td>{entry.description}</td>
                                <td>{entry.quantity}</td>
                                <td>{formatMoney(entry.unitPrice)}</td>
                                <td>{entry.tax}%</td>
                                <td>{formatMoney(entry.taxAmount)}</td>
                                <td>{formatMoney(entry.sellingPrice)}</td>
                                <td>
                                  {/* The line's final Sub Total, in red. */}
                                  <span className="text-danger">{formatMoney(entry.subTotal)}</span>
                                  {/* How the Sub Total is worked out (see subTotalWorking). */}
                                  {subTotalWorking(entry) && (
                                    <div className="small text-muted">{subTotalWorking(entry)}</div>
                                  )}
                                </td>
                                <td className="text-nowrap">
                                  {/* Edit: every supplier type (see canEditEntry). */}
                                  {canEditEntry(entry) ? (
                                    <Button
                                      variant="link"
                                      className="p-0 me-3 text-primary"
                                      title="Edit"
                                      aria-label="Edit"
                                      disabled={deletingLineId === entry.id}
                                      onClick={() => handleEditEntry(entry)}
                                    >
                                      <FaEdit />
                                    </Button>
                                  ) : null}
                                  <Button
                                    variant="link"
                                    className="p-0 text-danger"
                                    title="Delete"
                                    aria-label="Delete"
                                    disabled={deletingLineId === entry.id}
                                    onClick={() => handleDeleteEntry(entry)}
                                  >
                                    {deletingLineId === entry.id ? (
                                      <Spinner animation="border" size="sm" />
                                    ) : (
                                      "🗑"
                                    )}
                                  </Button>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan="10" className="text-center py-4 text-muted">
                                No entries added yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Summary Totals and Notes */}
                  <div className="mt-3 p-3 border rounded-3 bg-white shadow-sm">
                    <Row className="g-4">
                      <Col md={8}>
                        <Form.Group>
                          <Form.Label className="fw-bold text-secondary">Order Notes</Form.Label>
                          <Form.Control
                            as="textarea"
                            rows={4}
                            placeholder="Order Notes If Any..."
                            value={commonOrderNote}
                            onChange={(e) => setCommonOrderNote(e.target.value)}
                            style={{ borderRadius: "8px", border: "1px solid #ced4da" }}
                          />
                        </Form.Group>
                        {/* The booking is On Request after Submit; staff must
                            confirm it before this time or it is cancelled. */}
                        <Form.Group className="mt-3" style={{ maxWidth: "320px" }}>
                          <Form.Label className="fw-bold text-secondary">
                            Cancellation Deadline (UAE time) <span className="text-danger">*</span>
                          </Form.Label>
                          <Form.Control
                            type="datetime-local"
                            className={deadlineError ? "is-invalid" : ""}
                            value={cancellationDeadline}
                            min={uaeNowInputValue()}
                            onChange={(e) => {
                              setCancellationDeadline(e.target.value);
                              if (deadlineError) setDeadlineError("");
                            }}
                          />
                          {deadlineError ? (
                            <div className="text-danger small mt-1">{deadlineError}</div>
                          ) : (
                            <div className="text-muted small mt-1">
                              The booking stays On Request until it is confirmed; if it is not confirmed
                              by this time, it is cancelled automatically.
                            </div>
                          )}
                        </Form.Group>
                      </Col>
                      <Col md={4}>
                        <div className="d-flex flex-column gap-3">
                          <div>
                            <Form.Label className="small fw-semibold text-muted mb-1">Total Quantity</Form.Label>
                            <Form.Control
                              type="text"
                              readOnly
                              value={totalQuantity}
                              className="bg-light text-center fw-bold"
                              style={{ height: "45px", borderRadius: "8px" }}
                            />
                          </div>
                          <div>
                            <Form.Label className="small fw-semibold text-muted mb-1">Sub Total</Form.Label>
                            <Form.Control
                              type="text"
                              readOnly
                              value={subTotalText}
                              className="bg-light text-center fw-bold"
                              style={{ height: "45px", borderRadius: "8px" }}
                            />
                          </div>
                          <div>
                            <Form.Label className="small fw-semibold text-muted mb-1">Grand Total</Form.Label>
                            <Form.Control
                              type="text"
                              readOnly
                              value={subTotalText}
                              className="bg-light text-center fw-bold"
                              style={{ height: "45px", borderRadius: "8px", border: "1px solid #dee2e6" }}
                            />
                          </div>
                        </div>
                      </Col>
                    </Row>
                  </div>

                  <div className="d-flex justify-content-end mt-3 pt-3">
                    {/* Quotation — this flow has no price sidebar, so it sits
                        beside Submit, under the Grand Total it quotes. */}
                    <QuotationPdfCard
                      variant="button"
                      className="me-2 align-self-center"
                      buildPayload={buildOfflineQuotationPayload}
                      disabled={isSubmitting || supplierEntries.length === 0}
                    />
                    <Button
                      variant="success"
                      className="btn-final-submit-premium d-flex align-items-center gap-2"
                      onClick={handleFinalSubmit}
                      disabled={isSubmitting || supplierEntries.length === 0}
                      style={{
                        padding: "12px 40px",
                        fontSize: "1.1rem",
                        fontWeight: "600",
                        borderRadius: "8px",
                        boxShadow: "0 4px 6px rgba(0,0,0,0.1)",
                        transition: "all 0.3s ease"
                      }}
                    >
                      {isSubmitting ? (
                        <>
                          <Spinner animation="border" size="sm" />
                          Submitting...
                        </>
                      ) : (
                        <>Submit</>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </Card.Body>
          </Card>
            </div>
            {/* Ads carousel — only before the booking is created. Hidden once
                the supplier-entries panel takes over the working area. */}
            {!mainBasicId && <AdvertisementCarousel />}
          </div>
        </main>
      </div>
    </div>
  );
};

export default OfflineSearch;