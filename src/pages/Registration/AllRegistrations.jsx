import React, { useEffect, useMemo, useState } from "react";
import {
  Container,
  Card,
  Table,
  Spinner,
  Form,
  InputGroup,
  Pagination,
  Button,
} from "react-bootstrap";
import {
  FaSearch,
  FaInbox,
  FaSync,
  FaSort,
  FaSortAlphaDown,
  FaSortAlphaDownAlt,
  FaFileExcel,
} from "react-icons/fa";
import Sidebar from "../../components/Sidebar";
import TopBar from "../../components/TopBar";
import axiosInstance from "../../components/AxiosInstance";
import toast from "react-hot-toast";
import { downloadXlsx } from "../../utils/xlsxFile";

const PAGE_SIZE = 10;
// Fetch limit sent to each per-type list endpoint. Big enough to cover
// the entire dataset in this deployment while still bounded; if any one
// registration type ever grows beyond this we'll want a real server-
// side unified endpoint instead of merging client-side.
const FETCH_LIMIT = 1000;

// Every source that feeds the unified list. Each entry describes how
// to call the endpoint and how to project its DTO onto the common
// { id, type, companyName, contactPerson, city, country, mobile, email }
// row shape the table renders.
const SOURCES = [
  {
    key: "agent",
    label: "Agent",
    url: "/api/agent",
    params: { page: 0, limit: FETCH_LIMIT },
    map: (r) => ({
      id: r.id,
      type: "Agent",
      companyName: r.companyName,
      contactPerson: joinName(r.firstName, r.lastName),
      city: r.provinceName,
      country: r.countryName,
      mobile: r.mobileNumber,
      email: r.personalEmail,
      registeredAt: r.registeredDate,
    }),
  },
  {
    key: "hotel",
    label: "Hotel",
    url: "/api/hotels",
    params: { page: 0, limit: FETCH_LIMIT },
    map: (r) => {
      // Contact info on Hotel lives on a nested contactDetails[] list —
      // pick the first row (if any) as the visible contact.
      const c = Array.isArray(r.contactDetails) ? r.contactDetails[0] : null;
      return {
        id: r.hotelId ?? r.id,
        type: "Hotel",
        companyName: r.hotelName,
        contactPerson: c ? c.contactPerson : null,
        city: r.placeName || r.stateName,
        // HotelDTO carries only countryId, no countryName — leave blank
        // rather than show an id number.
        country: null,
        mobile: c ? c.mobileNumber : null,
        email: c ? c.personalEmail : null,
        registeredAt: r.createdDate,
      };
    },
  },
  {
    key: "cabProvider",
    label: "Cab Provider",
    url: "/api/cabProvider",
    params: { page: 0, limit: FETCH_LIMIT },
    map: (r) => ({
      id: r.cabprovider,
      type: "Cab Provider",
      companyName: r.providername,
      contactPerson: r.contactperson,
      city: null,
      country: null,
      mobile: r.phonenumber,
      email: r.emailid,
      registeredAt: r.createdDate,
    }),
  },
  {
    key: "activityProvider",
    label: "Activity Provider",
    url: "/api/activityProvider",
    params: { page: 0, limit: FETCH_LIMIT },
    map: (r) => ({
      id: r.providerId,
      type: "Activity Provider",
      companyName: r.providerName,
      contactPerson: joinName(r.firstName, r.lastName),
      city: r.cityName,
      country: r.countryName,
      mobile: r.mobileNo,
      email: r.emailId,
      registeredAt: r.createdDate,
    }),
  },
  {
    key: "supplier",
    label: "Supplier",
    url: "/api/supplier",
    params: { page: 0, limit: FETCH_LIMIT },
    map: (r) => ({
      id: r.supplierId ?? r.id,
      type: "Supplier",
      companyName: r.name,
      contactPerson: null,
      city: null,
      country: null,
      mobile: r.phoneNumber,
      email: r.email,
      registeredAt: r.createdDate,
    }),
  },
  {
    key: "restaurant",
    label: "Restaurant",
    // Restaurant is the one endpoint that doesn't accept page/limit —
    // it returns the entire list.
    url: "/api/restaurant/list",
    params: null,
    map: (r) => ({
      id: r.id ?? r.restaurantId,
      type: "Restaurant",
      companyName: r.restaurantName,
      contactPerson: null,
      city: r.cityName,
      country: r.countryName,
      mobile: r.contactNumber,
      email: r.email,
      registeredAt: r.createdDate,
    }),
  },
  {
    key: "schefferDriver",
    // The backend path uses capital-S SchefferDriver (see
    // SchefferDriverController @RequestMapping("/api/SchefferDriver")).
    label: "Chauffer Driver",
    url: "/api/SchefferDriver",
    params: { page: 0, limit: FETCH_LIMIT },
    map: (r) => ({
      id: r.cabprovider,
      type: "Chauffer Driver",
      companyName: r.providername,
      contactPerson: r.contactperson,
      city: null,
      country: null,
      mobile: r.phonenumber,
      email: r.emailid,
      registeredAt: r.createdDate,
    }),
  },
];

function joinName(first, last) {
  const parts = [first, last].filter((p) => p && String(p).trim());
  return parts.length ? parts.join(" ") : null;
}

// One source's list as table rows. Used by the table and by the Excel
// download, so both hold the same rows.
function toRows(src, data) {
  return data.map((raw, idx) => {
    const mapped = src.map(raw) || {};
    return {
      // Guarantee a unique React key even if the source's own id
      // is missing/duplicated across types.
      _key: `${src.key}-${mapped.id ?? idx}`,
      ...mapped,
    };
  });
}

// The Excel download reads each type page by page until a short page comes
// back, so it holds every registration even past FETCH_LIMIT. MAX_EXPORT_PAGES
// only stops a list that never ends.
const MAX_EXPORT_PAGES = 100;
const EXPORT_TIMEOUT_MS = 120000;

async function fetchAllOfSource(src) {
  if (!src.params) {
    const { data } = await axiosInstance.get(src.url, { timeout: EXPORT_TIMEOUT_MS });
    return Array.isArray(data) ? data : [];
  }
  const all = [];
  for (let page = 0; page < MAX_EXPORT_PAGES; page += 1) {
    const { data } = await axiosInstance.get(src.url, {
      params: { ...src.params, page },
      timeout: EXPORT_TIMEOUT_MS,
    });
    const list = Array.isArray(data) ? data : [];
    all.push(...list);
    if (list.length < src.params.limit) break;
  }
  return all;
}

// Columns of the Excel download — the table's columns in the same order and
// with the same values. Keep in step with the <thead> / <tbody> below.
const EXPORT_COLUMNS = [
  { header: "#", width: 6, type: "number", value: (r, index) => index + 1 },
  { header: "Type", width: 18, value: (r) => r.type },
  { header: "Agency Name", width: 32, value: (r) => r.companyName },
  { header: "Contact Person", width: 26, value: (r) => r.contactPerson },
  { header: "Designation", width: 14, value: () => "Owner" },
  { header: "City", width: 18, value: (r) => r.city },
  { header: "Country", width: 22, value: (r) => r.country },
  { header: "Mobile", width: 20, value: (r) => r.mobile },
  { header: "Email Address", width: 34, value: (r) => r.email },
];

// A missing value is an empty cell in the file (the table shows "-").
function exportCell(v) {
  if (typeof v === "number") return v;
  return v == null ? "" : String(v).trim();
}

function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Registration date as epoch ms, or null. The backend sends LocalDateTime
// as an ISO string ("2026-11-16T17:42:33.135059"); the array form
// ([y, m, d, h, mi, s, ns]) is handled too in case Jackson is set up that way.
function registeredTime(v) {
  if (v == null || v === "") return null;
  if (Array.isArray(v)) {
    const [y, mo = 1, d = 1, h = 0, mi = 0, sec = 0] = v;
    return new Date(y, mo - 1, d, h, mi, sec).getTime();
  }
  // Trim microseconds to milliseconds so every browser parses it.
  const iso = String(v).trim().replace(" ", "T").replace(/(\.\d{3})\d+/, "$1");
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

// Newest registration first, across every type. Rows without a date go
// last, newest id first.
export function compareLatestFirst(a, b) {
  const ta = registeredTime(a.registeredAt);
  const tb = registeredTime(b.registeredAt);
  if (ta != null && tb != null && ta !== tb) return tb - ta;
  if (ta != null && tb == null) return -1;
  if (ta == null && tb != null) return 1;
  const ia = Number(a.id);
  const ib = Number(b.id);
  if (Number.isFinite(ia) && Number.isFinite(ib) && ia !== ib) return ib - ia;
  return 0;
}

// Agency Name header sort: "default" keeps the latest registration on top,
// then each click goes A–Z → Z–A → back to default.
const NAME_SORT_NEXT = { default: "asc", asc: "desc", desc: "default" };
const NAME_SORT_META = {
  default: { Icon: FaSort, title: "Sort A–Z", ariaSort: "none" },
  asc: { Icon: FaSortAlphaDown, title: "Sort Z–A", ariaSort: "ascending" },
  desc: { Icon: FaSortAlphaDownAlt, title: "Back to latest first", ariaSort: "descending" },
};

// Agency names A–Z (or Z–A), case-insensitive and number-aware ("AG2"
// before "AG10"). Rows without a name stay at the bottom either way.
export function compareByName(a, b, dir = "asc") {
  const an = (a.companyName || "").toString().trim();
  const bn = (b.companyName || "").toString().trim();
  if (!an || !bn) return an ? -1 : bn ? 1 : 0;
  const c = an.localeCompare(bn, undefined, { sensitivity: "base", numeric: true });
  return dir === "desc" ? -c : c;
}

function display(v) {
  const s = v == null ? "" : String(v).trim();
  return s ? s : "-";
}

// Admin-only unified list of every company/entity registered under the
// Registration menu — Agents, Hotels, Cab Providers, Activity Providers,
// Suppliers, Restaurants, and Chauffer Drivers. Data is fetched in
// parallel from each type's existing list endpoint, normalised into a
// common row shape, and searched/paginated entirely client-side. The
// Designation column is always "Owner" — that field isn't stored on any
// of these entities today.
export default function AllRegistrations() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);
  const [nameSort, setNameSort] = useState("default");
  const [exporting, setExporting] = useState(false);

  // Excel download: every registration of every type, read fresh from the
  // server. The search box and the Agency Name sort are not applied — the
  // file is always the full list, latest registration first. If any type
  // fails to load, nothing is downloaded, so the file is never short.
  const handleExport = async () => {
    setExporting(true);
    try {
      const results = await Promise.allSettled(SOURCES.map(fetchAllOfSource));
      const failed = SOURCES.filter((_, i) => results[i].status === "rejected").map(
        (s) => s.label,
      );
      if (failed.length) {
        toast.error(
          `Excel not downloaded — could not load: ${failed.join(", ")}. Please try again.`,
        );
        return;
      }

      // A row read twice across page boundaries is kept once.
      const seen = new Set();
      const all = results
        .flatMap((res, i) => toRows(SOURCES[i], res.value))
        .filter((r) => (seen.has(r._key) ? false : seen.add(r._key)));
      all.sort(compareLatestFirst);

      if (all.length === 0) {
        toast.error("No registrations to download");
        return;
      }
      downloadXlsx({
        fileName: `all-registrations_${todayIso()}.xlsx`,
        sheetName: "All Registrations",
        columns: EXPORT_COLUMNS,
        rows: all.map((r, index) => EXPORT_COLUMNS.map((col) => exportCell(col.value(r, index)))),
      });
      toast.success(
        `Downloaded ${all.length} ${all.length === 1 ? "registration" : "registrations"}`,
      );
    } catch (err) {
      toast.error("Could not download the registrations. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const fetchAll = async () => {
      setLoading(true);
      const results = await Promise.allSettled(
        SOURCES.map((s) =>
          s.params
            ? axiosInstance.get(s.url, { params: s.params })
            : axiosInstance.get(s.url),
        ),
      );
      if (cancelled) return;

      const failedLabels = [];
      const merged = [];
      results.forEach((res, i) => {
        const src = SOURCES[i];
        if (res.status === "fulfilled") {
          const data = Array.isArray(res.value?.data) ? res.value.data : [];
          merged.push(...toRows(src, data));
        } else {
          failedLabels.push(src.label);
        }
      });

      // Latest registration on top.
      merged.sort(compareLatestFirst);

      setRows(merged);
      setLoading(false);
      if (failedLabels.length) {
        toast.error(
          `Some registration types failed to load: ${failedLabels.join(", ")}`,
        );
      }
    };
    fetchAll();
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.type, r.companyName, r.contactPerson, r.city, r.country, r.mobile, r.email]
        .map((v) => (v == null ? "" : String(v).toLowerCase()))
        .some((v) => v.includes(q)),
    );
  }, [rows, search]);

  // rows are already latest-first, so "default" needs no sort.
  const sorted = useMemo(() => {
    if (nameSort === "default") return filtered;
    return [...filtered].sort((a, b) => compareByName(a, b, nameSort));
  }, [filtered, nameSort]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, nameSort]);

  const nameSortMeta = NAME_SORT_META[nameSort];
  const NameSortIcon = nameSortMeta.Icon;

  const totalCount = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = sorted.slice(startIdx, startIdx + PAGE_SIZE);
  const displayStart = totalCount === 0 ? 0 : startIdx + 1;
  const displayEnd = Math.min(startIdx + PAGE_SIZE, totalCount);

  const pageWindow = useMemo(() => {
    const windowSize = 5;
    const startPage = Math.max(
      1,
      Math.min(safePage - Math.floor(windowSize / 2), totalPages - windowSize + 1),
    );
    const endPage = Math.min(totalPages, startPage + windowSize - 1);
    return Array.from({ length: endPage - startPage + 1 }, (_, i) => startPage + i);
  }, [safePage, totalPages]);

  const goToPage = (p) => {
    if (p < 1 || p > totalPages) return;
    setCurrentPage(p);
  };

  return (
    <div className="min-vh-100 bg-light d-flex flex-column">
      <TopBar />
      <div className="d-flex flex-grow-1">
        <Sidebar />
        <main className="flex-grow-1 p-3" style={{ width: "100%", overflow: "hidden" }}>
          <Container
            fluid
            style={{ maxWidth: "100%", paddingLeft: "0.5rem", paddingRight: "0.5rem" }}
          >
            <div className="d-flex justify-content-between align-items-end mb-3 flex-wrap gap-2">
              <div>
                <h3 className="fw-bold text-dark mb-2">All Registrations</h3>
                <InputGroup style={{ height: "40px", width: "360px" }}>
                  <InputGroup.Text
                    style={{
                      backgroundColor: "#f8f9fa",
                      borderRight: "none",
                      borderColor: "#dee2e6",
                    }}
                  >
                    <FaSearch style={{ color: "#6c757d" }} />
                  </InputGroup.Text>
                  <Form.Control
                    type="text"
                    placeholder="Search by type, company, city, mobile, email…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{
                      borderLeft: "none",
                      fontSize: "0.85rem",
                      borderColor: "#dee2e6",
                      height: "40px",
                    }}
                  />
                </InputGroup>
              </div>
              {/* <button
                type="button"
                className="btn d-inline-flex align-items-center gap-2"
                onClick={() => setRefreshTick((t) => t + 1)}
                disabled={loading}
                style={{
                  border: "1.5px solid #c0392b",
                  color: "#c0392b",
                  background: "#fff",
                  fontWeight: 600,
                  fontSize: "0.85rem",
                  borderRadius: "8px",
                  height: "40px",
                }}
              >
                <FaSync /> Refresh
              </button> */}
              <Button
                variant="outline-success"
                size="sm"
                onClick={handleExport}
                disabled={loading || exporting}
                title="Download every registration as an Excel file (search is not applied)"
                className="d-inline-flex align-items-center"
                style={{ fontSize: "0.85rem", height: "40px", whiteSpace: "nowrap" }}
              >
                {exporting ? (
                  <Spinner animation="border" size="sm" className="me-2" />
                ) : (
                  <FaFileExcel className="me-1" />
                )}
                {exporting ? "Preparing…" : "Excel"}
              </Button>
            </div>

            <Card className="border mb-3 shadow-sm" style={{ borderRadius: "6px" }}>
              <Card.Header
                className="d-flex justify-content-between align-items-center text-dark border-bottom py-2"
                style={{ 
                  borderRadius: "6px 6px 0 0",
                  backgroundColor: "#f8f9fa",
                  fontSize: "0.875rem",
                  fontWeight: 600,
                }}
              >
                <span>Registered Entities</span>
                <span className="text-muted" style={{ fontSize: "0.75rem", fontWeight: 500 }}>
                  {loading ? "Loading…" : `${totalCount} total`}
                </span>
              </Card.Header>
              <Card.Body style={{ padding: "1.5rem 1rem 1rem" }}>
                {loading ? (
                  <div className="text-center py-5">
                    <Spinner animation="border" variant="primary" />
                    <p className="mt-3 text-muted">Loading registrations…</p>
                  </div>
                ) : pageRows.length === 0 ? (
                  <div className="text-center py-5 text-muted">
                    <FaInbox className="display-4 mb-3" style={{ opacity: 0.4 }} />
                    <h6 className="fw-semibold">No registrations found</h6>
                    <p className="mb-0 small">
                      {search
                        ? "No entries match your search."
                        : "No agents, hotels or providers registered yet."}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="table-responsive saas-table-wrap">
                      <Table hover className="mb-0 align-middle saas-table">
                        <thead>
                          <tr>
                            <th style={{ width: "48px" }}>#</th>
                            <th>Type</th>
                            <th aria-sort={nameSortMeta.ariaSort}>
                              <button
                                type="button"
                                onClick={() => setNameSort((s) => NAME_SORT_NEXT[s])}
                                title={nameSortMeta.title}
                                aria-label={`Agency Name, ${nameSortMeta.title}`}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  background: "none",
                                  border: 0,
                                  padding: 0,
                                  color: "inherit",
                                  font: "inherit",
                                  letterSpacing: "inherit",
                                  textTransform: "inherit",
                                  cursor: "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                Agency Name
                                <NameSortIcon
                                  aria-hidden="true"
                                  style={{
                                    fontSize: "0.85rem",
                                    color: nameSort === "default" ? "#adb5bd" : "#ec0b43",
                                  }}
                                />
                              </button>
                            </th>
                            <th>Contact Person</th>
                            <th>Designation</th>
                            <th>City</th>
                            <th>Country</th>
                            <th>Mobile</th>
                            <th>Email Address</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageRows.map((r, idx) => (
                            <tr key={r._key}>
                              <td className="text-muted">{displayStart + idx}</td>
                              <td>
                                <span
                                  className="d-inline-block px-2 py-1 rounded"
                                  style={{
                                    backgroundColor: "#eff6ff",
                                    color: "#1d4ed8",
                                    fontSize: "0.7rem",
                                    fontWeight: 600,
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {r.type}
                                </span>
                              </td>
                              <td className="fw-semibold text-dark">{display(r.companyName)}</td>
                              <td>{display(r.contactPerson)}</td>
                              <td>Owner</td>
                              <td>{display(r.city)}</td>
                              <td>{display(r.country)}</td>
                              <td>{display(r.mobile)}</td>
                              <td>{display(r.email)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>

                    <style>{`
                      .saas-table-wrap { border: 1px solid #eaecf0; border-radius: 8px; overflow-x: auto; }
                      .saas-table { font-size: 0.8rem; margin-bottom: 0; }
                      .saas-table thead th {
                        background-color: #f9fafb;
                        color: #667085;
                        font-size: 0.68rem;
                        font-weight: 600;
                        text-transform: uppercase;
                        letter-spacing: 0.04em;
                        border-bottom: 1px solid #eaecf0;
                        border-top: none;
                        padding: 0.65rem 0.75rem;
                        white-space: nowrap;
                      }
                      .saas-table tbody td {
                        padding: 0.65rem 0.75rem;
                        border-top: 1px solid #f2f4f7;
                        vertical-align: middle;
                        color: #344054;
                      }
                      .saas-table tbody tr:first-child td { border-top: none; }
                      .saas-table tbody tr:hover { background-color: #fafbfc; }
                    `}</style>

                    <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mt-3">
                      <div className="text-muted" style={{ fontSize: "0.875rem" }}>
                        Showing <span className="fw-semibold text-dark">{displayStart}</span> to{" "}
                        <span className="fw-semibold text-dark">{displayEnd}</span> of{" "}
                        <span className="fw-semibold text-dark">{totalCount}</span> entries
                      </div>
                      <Pagination className="mb-0">
                        <Pagination.Prev
                          disabled={safePage === 1}
                          onClick={() => goToPage(safePage - 1)}
                          style={{
                            cursor: safePage === 1 ? "not-allowed" : "pointer",
                            opacity: safePage === 1 ? 0.5 : 1,
                          }}
                        />
                        {pageWindow.map((pageNumber) => (
                          <Pagination.Item
                            key={pageNumber}
                            active={safePage === pageNumber}
                            onClick={() => goToPage(pageNumber)}
                            style={{ cursor: "pointer", minWidth: "38px", textAlign: "center" }}
                          >
                            {pageNumber}
                          </Pagination.Item>
                        ))}
                        <Pagination.Next
                          disabled={safePage === totalPages}
                          onClick={() => goToPage(safePage + 1)}
                          style={{
                            cursor: safePage === totalPages ? "not-allowed" : "pointer",
                            opacity: safePage === totalPages ? 0.5 : 1,
                          }}
                        />
                      </Pagination>
                    </div>
                  </>
                )}
              </Card.Body>
            </Card>
          </Container>
        </main>
      </div>
    </div>
  );
}
