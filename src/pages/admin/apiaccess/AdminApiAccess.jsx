import React, { useCallback, useEffect, useState } from "react";
import {
  Card,
  Table,
  Badge,
  Form,
  Button,
  Modal,
  Row,
  Col,
  Nav,
  Tab,
  Spinner,
  InputGroup,
} from "react-bootstrap";
import Sidebar from "../../../components/Sidebar";
import Topbar from "../../../components/TopBar";
import BackButton from "../../../components/BackButton";
import axiosInstance from "../../../components/AxiosInstance";
import { toast } from "react-hot-toast";
import { FaKey, FaEye, FaEyeSlash } from "react-icons/fa";
import { apiDisplayName as apiDisplayNameFor } from "../../../utils/apiDisplayName";

/**
 * Admin-side API access screen. Shows the APIs super_admin has enabled
 * for this admin's company, and lets the admin:
 *   1. Turn each API on/off (subtractive — never widens super_admin's set)
 *   2. Pick Test vs Live as the active credential set per API
 *   3. Enter Test AND Live credentials per API (schema differs per API)
 *
 * Every request is JWT-scoped to the caller's company by the backend —
 * this page never sends a companyProfileId over the wire.
 */
const BASE = "/api/admin/api-access";

/**
 * Per-API credential form schema. Keys match the JSON payload the backend
 * stores in {@code company_api_credentials.credentials}. Kept on the FE
 * because rendering is UI-side; the BE never introspects the JSON.
 */
const CREDENTIAL_SCHEMAS = {
  RATEHAWK: [
    { key: "baseurl", label: "Base URL (app.ratehawk.baseurl)", type: "text" },
    { key: "username", label: "Username (app.ratehawk.username)", type: "text" },
    { key: "password", label: "Password (app.ratehawk.password)", type: "password" },
  ],
  DARINA: [
    { key: "secStr", label: "Security String", type: "password" },
    { key: "accountName", label: "Account Name", type: "text" },
    { key: "username", label: "Username", type: "text" },
    { key: "password", label: "Password", type: "password" },
    { key: "agentId", label: "Agent ID", type: "text" },
  ],
  IWTX: [
    { key: "url", label: "Search URL", type: "text" },
    { key: "availabilityUrl", label: "Availability URL", type: "text" },
    // Booking + cancellation both derive their endpoint from this field
    // (IwtxHotelBookingService.pickBookUrl reads "bookUrl", then falls
    // back to "book_url", then to iwtx.api.book.url in
    // application.properties). Without it, IWTX book/cancel throws
    // "IWTX book URL is not configured" even though search works fine
    // off the two URLs above.
    { key: "bookUrl", label: "Book URL (iwtx.api.book.url)", type: "text" },
    { key: "password", label: "Password", type: "password" },
    { key: "code", label: "Code", type: "text" },
    { key: "token", label: "Token", type: "password" },
  ],
  X3: [
    { key: "url", label: "Search URL (x3.api.url)", type: "text" },
    { key: "availabilityUrl", label: "Availability URL (x3.api.availability.url)", type: "text" },
    // Booking + cancellation both derive their endpoint from this field
    // (X3HotelBookingService.pickBookUrl reads "bookUrl", then falls back
    // to "book_url", then to x3.api.book.url in application.properties).
    // Without it, X3 book/cancel throws "X3 book URL is not configured"
    // even though search works fine off the two URLs above.
    { key: "bookUrl", label: "Book URL (x3.api.book.url)", type: "text" },
    { key: "code", label: "Client Code (x3.api.code)", type: "text" },
    { key: "password", label: "Password (x3.api.password)", type: "password" },
    { key: "token", label: "Token (x3.api.token)", type: "password" },
  ],
  ATHARVA: [
    { key: "baseUrl", label: "Base URL (atharva.api.baseurl)", type: "text" },
    { key: "username", label: "Username (atharva.api.username)", type: "text" },
    { key: "password", label: "Password (atharva.api.password)", type: "password" },
  ],
  JUMEIRAH: [
    { key: "baseUrl", label: "Base URL", type: "text" },
    { key: "subscriptionKey", label: "Subscription Key (Ocp-Apim-Subscription-Key)", type: "password" },
    { key: "promoCode", label: "Promo Code", type: "text" },
    { key: "apiVersion", label: "API Endpoint Path", type: "text" },
  ],
  JUNIPER: [
    { key: "login", label: "Login (juniper.api.login)", type: "text" },
    { key: "password", label: "Password (juniper.api.password)", type: "password" },
    { key: "language", label: "Language (juniper.api.language)", type: "text" },
  ],
  // Keys map to GrnCredentials.fromMap() on the backend, which accepts
  // baseUrl/base-url/base_url/url and apiKey/api-key/api_key/key.
  GRN: [
    { key: "baseUrl", label: "Base URL (grn.api.base-url)", type: "text" },
    { key: "apiKey", label: "API Key (grn.api.key)", type: "password" },
  ],

  // Keys map to GoGlobalCredentials.fromMap() on the backend, which also
  // accepts base-url/base_url/url, agencyId/agency-id, userName/username
  // and passwd/pwd. GoGlobal issues a DEDICATED endpoint per client, so
  // baseUrl is the origin only and servicePath is appended to it — leave
  // servicePath blank to fall back to goglobal.api.service-path.
  GOGLOBAL: [
    { key: "baseUrl", label: "Base URL (goglobal.api.base-url)", type: "text" },
    { key: "servicePath", label: "Service Path — optional (goglobal.api.service-path)", type: "text" },
    { key: "agency", label: "Agency ID (goglobal.api.agency)", type: "text" },
    { key: "user", label: "User (goglobal.api.user)", type: "text" },
    { key: "password", label: "Password (goglobal.api.password)", type: "password" },
  ],
  // ATHARVA_V2 — Atharva XConnect Hotel Service API, separate from ATHARVA.
  // Base URL without the /hotel path (e.g. http://test.services.xconnect.in);
  // username / password go in the UserName / Password request headers.
  ATHARVA_V2: [
    { key: "baseUrl", label: "Base URL (atharvav2.api.base-url)", type: "text" },
    { key: "username", label: "Username (atharvav2.api.username)", type: "text" },
    { key: "password", label: "Password (atharvav2.api.password)", type: "password" },
  ],

  // IWay (i'way BS Transfers). Keys map to IwayAuthService.pick* on the
  // backend — same DB-first-with-properties-fallback pattern as ATHARVA
  // / IWTX. Base URL is the "/transnextgen" prefix only; the /v4 (or
  // whatever version the API is on) is set separately so ops can move
  // to a new major without editing the base URL.
  IWAY: [
    { key: "baseUrl", label: "Base URL (iway.api.baseUrl)", type: "text" },
    { key: "version", label: "API Version (v4)", type: "text" },
    { key: "userId", label: "User ID (iway.api.userId)", type: "text" },
    { key: "login", label: "Login (iway.api.login)", type: "text" },
    { key: "password", label: "Password (iway.api.password)", type: "password" },
    { key: "currency", label: "Default Currency (e.g. AED)", type: "text" },
    { key: "lang", label: "Response Language (e.g. en)", type: "text" },
    { key: "imagesUrl", label: "Images URL (car photos base)", type: "text" },
    { key: "platform", label: "Platform ID (guide §11.6 — 7 for API)", type: "text" },
  ],

  // Amadeus Web Services (SOAP) — the only FLIGHT supplier in the catalog.
  //
  // UNLIKE every other entry in this map, these keys are RECORD-KEEPING ONLY
  // (decision of 14 Dec 2026). ATHARVA / IWTX / IWAY / GRN / GOGLOBAL are read
  // back by their services through HotelApiCredentialsResolver; Amadeus is
  // not — AmadeusProperties binds amadeus.api.* straight from
  // application.properties and never consults the vault. Saving here does not
  // change which Amadeus account the flight calls use. The modal says so on
  // screen; keep that banner if you touch this.
  // Labels mirror the wording on the Amadeus credential letter ("WSAP",
  // "WBS User ID", "Clear Password", "List of offices", "Duty code") so ops
  // can copy it across field by field without guessing which is which.
  //
  // The letter's "Base64 PWD" has no field on purpose: the security header
  // uses PasswordDigest (SHA-1 over nonce + created + password), which needs
  // the CLEAR password — see AmadeusSoapEnvelopeBuilder.passwordDigest. The
  // Base64 form is only for the PasswordText scheme, which we never send, so
  // a field for it would be one more secret stored and never read.
  AMADEUS: [
    { key: "endpointUrl", label: "Endpoint URL — node + WSAP (amadeus.api.endpoint-url)", type: "text" },
    { key: "wsap", label: "WSAP — reference only; it is the last path segment of the URL above", type: "text" },
    { key: "username", label: "WBS User ID (amadeus.api.username)", type: "text" },
    { key: "password", label: "Clear Password (amadeus.api.password)", type: "password" },
    { key: "officeId", label: "List of Offices / Office ID (amadeus.api.office-id)", type: "text" },
    { key: "dutyCode", label: "Duty Code — blank = SU (AgentDutyCode)", type: "text" },
    { key: "requestorType", label: "Requestor Type — blank = U (RequestorType)", type: "text" },
    { key: "originator", label: "Originator — reference only; not sent in the SOAP header today", type: "text" },
    { key: "marketIataCode", label: "Market IATA Code — optional, blank = office default", type: "text" },
    { key: "defaultCurrency", label: "Default Currency (e.g. AED)", type: "text" },
    { key: "defaultMarkupPercent", label: "Default Markup % (e.g. 2)", type: "text" },
  ],

  // CC Avenue payment gateway (card payments) — MARS → Settings → API Keys.
  // Keys map to CCAvenueCredentialResolver on the backend (same DB-first,
  // per-field properties fallback as the suppliers above). The working key
  // is masked like every other "key" field; the access code is sent to the
  // customer's browser on every payment anyway, so it is a plain field.
  // Gateway / status URLs, currency and language stay in the properties.
  CCAVENUE: [
    { key: "merchantId", label: "Merchant ID (ccavenue.api.merchant-id)", type: "text" },
    { key: "accessCode", label: "Access Code (ccavenue.api.access-code)", type: "text" },
    { key: "workingKey", label: "Working Key (ccavenue.api.working-key)", type: "password" },
  ],

  // INHOUSE reads from the app's own DB — no external credentials to set.
  INHOUSE: [],
};

const MASK = "••••••••";

// Supplier name for this page (display-only overrides in utils/apiDisplayName).
const apiDisplayName = (row) => apiDisplayNameFor(row?.apiCode, row?.apiName);

export default function AdminApiAccess() {
  const [rows, setRows] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [busyRowId, setBusyRowId] = useState(null);

  const [credModal, setCredModal] = useState(null);

  const fetchRows = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await axiosInstance.get(BASE);
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      const msg =
        e?.response?.data?.message ||
        e?.response?.data ||
        "Failed to load API access list";
      toast.error(typeof msg === "string" ? msg : "Failed to load");
      setRows([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  const toggleRow = async (row, nextEnabled) => {
    setBusyRowId(row.externalApiId);
    try {
      await axiosInstance.patch(`${BASE}/${row.externalApiId}/toggle`, {
        enabled: nextEnabled,
      });
      toast.success(
        `${apiDisplayName(row)} ${nextEnabled ? "enabled" : "disabled"}`,
      );
      await fetchRows();
    } catch (e) {
      const msg =
        e?.response?.data?.message ||
        e?.response?.data ||
        "Toggle failed";
      toast.error(typeof msg === "string" ? msg : "Toggle failed");
    } finally {
      setBusyRowId(null);
    }
  };

  const setActiveEnv = async (row, env) => {
    if (row.activeEnvironment === env) return;
    setBusyRowId(row.externalApiId);
    try {
      await axiosInstance.patch(
        `${BASE}/${row.externalApiId}/active-environment`,
        { environment: env },
      );
      await fetchRows();
    } catch (e) {
      toast.error("Failed to switch environment");
    } finally {
      setBusyRowId(null);
    }
  };

  const openCredModal = (row) => {
    setCredModal({ row, env: row.activeEnvironment || "LIVE" });
  };

  return (
    <div className="min-vh-100 bg-light d-flex flex-column">
      <style>{`
        .adm-aa-card { border: 1px solid #eef0f2; }
        .adm-aa-header {
          background: linear-gradient(180deg,#ffffff 0%,#fafbfc 100%);
          border-bottom: 1px solid #eef0f2;
          padding: 14px 18px;
        }
        .adm-aa-title { font-size: 15px; font-weight: 600; color: #111827; }
        .adm-aa-sub   { font-size: 12px; color: #6b7280; margin-top: 2px; }
        .adm-aa-table thead th {
          text-transform: uppercase; letter-spacing: .04em;
          font-size: 11px; font-weight: 600; color: #6b7280;
          background: #fafbfc; border-top: none;
          padding: 10px 12px !important;
        }
        .adm-aa-table tbody td { padding: 10px 12px !important; vertical-align: middle; }
        .adm-aa-api-name { font-size: 13.5px; font-weight: 600; color: #111827; line-height: 1.2; }
        .adm-aa-api-code {
          display: inline-block; margin-top: 3px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 11px; color: #6b7280;
          background: #f3f4f6; padding: 1px 6px; border-radius: 4px;
        }
        .adm-aa-seg {
          display: inline-flex; padding: 2px; border-radius: 8px;
          background: #f3f4f6; border: 1px solid #e5e7eb;
        }
        .adm-aa-seg button {
          border: none; background: transparent; padding: 4px 12px;
          font-size: 12px; font-weight: 500; color: #6b7280;
          border-radius: 6px; cursor: pointer; transition: all .12s ease;
        }
        .adm-aa-seg button:disabled { cursor: not-allowed; opacity: .55; }
        .adm-aa-seg button.on {
          background: #ffffff; color: #111827;
          box-shadow: 0 1px 2px rgba(17,24,39,.08);
        }
        .adm-aa-seg button.on.live { color: #059669; }
        .adm-aa-seg button.on.test { color: #d97706; }
        .adm-aa-cred-pair { display: inline-flex; gap: 6px; align-items: center; }
        .adm-aa-cred-pill {
          display: inline-flex; align-items: center; gap: 4px;
          font-size: 11px; font-weight: 500; padding: 2px 8px;
          border-radius: 999px; border: 1px solid transparent;
        }
        .adm-aa-cred-pill.on   { background: #ecfdf5; color: #059669; border-color: #a7f3d0; }
        .adm-aa-cred-pill.off  { background: #f9fafb; color: #9ca3af; border-color: #e5e7eb; }
        .adm-aa-status-switch .form-check-input { margin-top: 0; }
        .adm-aa-status-label {
          font-size: 12px; font-weight: 500; margin-left: 6px;
        }
        .adm-aa-status-label.on  { color: #059669; }
        .adm-aa-status-label.off { color: #9ca3af; }
        .adm-aa-btn-creds {
          font-size: 12px; font-weight: 500; padding: 4px 10px;
          border-radius: 6px;
        }
      `}</style>
      <Topbar />
      <div className="d-flex flex-grow-1">
        <Sidebar />
        <main className="flex-grow-1 p-4">
          <Card className="adm-aa-card shadow-sm rounded-3">
            <div className="adm-aa-header d-flex align-items-center gap-2">
              <BackButton fallback="/adminDashboard" />
              <div className="flex-grow-1">
                <div className="adm-aa-title">API Access</div>
                <div className="adm-aa-sub">
                  Turn suppliers on/off, save Test &amp; Live credentials, and pick which environment is used at booking time.
                </div>
              </div>
            </div>
            <Card.Body className="p-0">
              <Table hover className="adm-aa-table mb-0 align-middle">
                <thead>
                  <tr>
                    <th style={{ width: 44, textAlign: "center" }}>#</th>
                    <th>API</th>
                    <th style={{ width: 140 }}>Status</th>
                    <th style={{ width: 180 }}>Environment</th>
                    <th style={{ width: 200 }}>Credentials</th>
                    <th style={{ width: 130, textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => {
                    const schemaEmpty = (CREDENTIAL_SCHEMAS[row.apiCode?.toUpperCase()] || []).length === 0;
                    const busy = busyRowId === row.externalApiId;
                    const envDisabled = busy || !row.enabledByAdmin;
                    return (
                    <tr key={row.externalApiId}>
                      <td className="text-muted" style={{ textAlign: "center" }}>{idx + 1}</td>
                      <td>
                        <div className="adm-aa-api-name">{apiDisplayName(row)}</div>
                        <span className="adm-aa-api-code">{row.apiCode}</span>
                      </td>
                      <td>
                        <div className="d-inline-flex align-items-center adm-aa-status-switch">
                          <Form.Check
                            type="switch"
                            id={`toggle-${row.externalApiId}`}
                            checked={!!row.enabledByAdmin}
                            disabled={busy}
                            onChange={(e) => toggleRow(row, e.target.checked)}
                            label=""
                          />
                          <span className={`adm-aa-status-label ${row.enabledByAdmin ? "on" : "off"}`}>
                            {row.enabledByAdmin ? "Enabled" : "Disabled"}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="adm-aa-seg" role="group" aria-label="Active environment">
                          {["TEST", "LIVE"].map((env) => {
                            const on = row.activeEnvironment === env;
                            return (
                              <button
                                key={env}
                                type="button"
                                className={`${on ? "on" : ""} ${env === "LIVE" ? "live" : "test"}`}
                                onClick={() => setActiveEnv(row, env)}
                                disabled={envDisabled}
                                title={envDisabled && !row.enabledByAdmin ? "Enable this API first" : `Use ${env} credentials`}
                              >
                                {env === "TEST" ? "Test" : "Live"}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td>
                        <div className="adm-aa-cred-pair">
                          <span className={`adm-aa-cred-pill ${row.hasTestCredentials ? "on" : "off"}`}>
                            <span style={{ opacity: .6 }}>TEST</span>
                            {row.hasTestCredentials ? "✓" : "—"}
                          </span>
                          <span className={`adm-aa-cred-pill ${row.hasLiveCredentials ? "on" : "off"}`}>
                            <span style={{ opacity: .6 }}>LIVE</span>
                            {row.hasLiveCredentials ? "✓" : "—"}
                          </span>
                        </div>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <Button
                          size="sm"
                          variant="outline-primary"
                          className="adm-aa-btn-creds"
                          onClick={() => openCredModal(row)}
                          disabled={schemaEmpty}
                          title={schemaEmpty ? "This API has no external credentials" : "Manage credentials"}
                        >
                          <FaKey style={{ marginRight: 4 }} />
                          Manage
                        </Button>
                      </td>
                    </tr>
                    );
                  })}
                  {isLoading && (
                    <tr>
                      <td colSpan={6} className="text-center text-muted py-4">
                        <Spinner animation="border" size="sm" className="me-2" />
                        Loading…
                      </td>
                    </tr>
                  )}
                  {!isLoading && rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center text-muted py-4">
                        No APIs enabled by super_admin for your company yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </Table>
            </Card.Body>
          </Card>
        </main>
      </div>

      {credModal && (
        <CredentialsModal
          row={credModal.row}
          initialEnv={credModal.env}
          onClose={() => setCredModal(null)}
          onSaved={async () => {
            setCredModal(null);
            await fetchRows();
          }}
        />
      )}
    </div>
  );
}

/**
 * Test/Live tabs with per-API form fields. On open we fetch the currently
 * stored blob for each env (masked); saving posts back the merged blob —
 * fields left at the mask sentinel are preserved server-side so a user
 * editing only one field doesn't accidentally clear the others.
 */
function CredentialsModal({ row, initialEnv, onClose, onSaved }) {
  const [env, setEnv] = useState(initialEnv);
  const [values, setValues] = useState({ TEST: {}, LIVE: {} });
  // Whether each env currently has something stored, straight from the GET's
  // `exists` flag. Drives the difference between "you saved nothing" (reject)
  // and "you deliberately wiped what was there" (confirm).
  const [existing, setExisting] = useState({ TEST: false, LIVE: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Per-field password visibility toggle. Keyed by `${env}:${fieldKey}` so
  // the TEST and LIVE tabs track independently and toggling one does not
  // reveal the other.
  const [shownFields, setShownFields] = useState(() => new Set());
  // Environments (TEST/LIVE) for which we have already fetched the
  // unmasked credentials via ?reveal=true. The default GET returns
  // MASK ("••••••••") for password/token/secStr keys so the browser
  // never receives plaintext until the operator explicitly asks — that
  // ask happens the first time they click the eye icon on that tab.
  const [revealedEnvs, setRevealedEnvs] = useState(() => new Set());

  const flipShownState = (fieldId) =>
    setShownFields((prev) => {
      const next = new Set(prev);
      if (next.has(fieldId)) next.delete(fieldId);
      else next.add(fieldId);
      return next;
    });

  const toggleShown = async (fieldId, thisEnv) => {
    const willShow = !shownFields.has(fieldId);
    if (willShow && !revealedEnvs.has(thisEnv)) {
      try {
        const res = await axiosInstance.get(
          `${BASE}/${row.externalApiId}/credentials/${thisEnv}`,
          { params: { reveal: true } },
        );
        const unmasked = res?.data?.credentials || {};
        // Only overwrite entries the operator has NOT already retyped in
        // this session (i.e. still hold the MASK sentinel from the initial
        // load) — otherwise clicking the eye would clobber in-progress
        // edits.
        setValues((prev) => {
          const currentEnv = prev[thisEnv] || {};
          const merged = { ...currentEnv };
          Object.entries(unmasked).forEach(([k, v]) => {
            if (merged[k] === MASK || merged[k] == null || merged[k] === "") {
              merged[k] = v;
            }
          });
          return { ...prev, [thisEnv]: merged };
        });
        setRevealedEnvs((prev) => {
          const next = new Set(prev);
          next.add(thisEnv);
          return next;
        });
      } catch (e) {
        // Fall through — the eye still flips, the user just keeps seeing
        // the MASK. A toast keeps the failure visible.
        toast.error("Could not reveal saved credentials");
      }
    }
    flipShownState(fieldId);
  };

  const schema = CREDENTIAL_SCHEMAS[row.apiCode?.toUpperCase()] || [];

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [t, l] = await Promise.all([
          axiosInstance
            .get(`${BASE}/${row.externalApiId}/credentials/TEST`)
            .then((r) => r.data)
            .catch(() => ({ credentials: {} })),
          axiosInstance
            .get(`${BASE}/${row.externalApiId}/credentials/LIVE`)
            .then((r) => r.data)
            .catch(() => ({ credentials: {} })),
        ]);
        if (cancelled) return;
        setValues({
          TEST: t?.credentials || {},
          LIVE: l?.credentials || {},
        });
        setExisting({
          TEST: !!t?.exists,
          LIVE: !!l?.exists,
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [row.externalApiId]);

  const patchField = (currentEnv, key, val) =>
    setValues((prev) => ({
      ...prev,
      [currentEnv]: { ...prev[currentEnv], [key]: val },
    }));

  const save = async () => {
    const current = values[env] || {};

    // A field still holding the mask means "keep the stored secret", so it
    // counts as a value — only a form with no masks AND no typed text is
    // actually empty. Saving one of those used to write {"password":"",…},
    // which lit the green pill and then masked the empty value forever.
    const keepsExisting = schema.some((f) => current[f.key] === MASK);
    const hasTyped = schema.some(
      (f) => current[f.key] !== MASK && String(current[f.key] ?? "").trim() !== "",
    );
    const willBeEmpty = !keepsExisting && !hasTyped;

    if (willBeEmpty && !existing[env]) {
      toast.error(`Enter at least one ${env} value before saving.`);
      return;
    }
    if (willBeEmpty && existing[env]) {
      const proceed = window.confirm(
        `This clears the saved ${env} credentials for ${apiDisplayName(row)}. Continue?`,
      );
      if (!proceed) return;
    }

    // Trim on the way out. Blanks are sent on purpose — the backend reads a
    // blank as "clear this key" and drops it from the stored blob.
    const payload = {};
    Object.entries(current).forEach(([k, v]) => {
      payload[k] = typeof v === "string" ? v.trim() : v;
    });

    setSaving(true);
    try {
      const res = await axiosInstance.put(
        `${BASE}/${row.externalApiId}/credentials/${env}`,
        payload,
      );
      toast.success(
        res?.data?.cleared
          ? `${env} credentials cleared`
          : `${env} credentials saved`,
      );
      await onSaved();
    } catch (e) {
      const msg =
        e?.response?.data?.message ||
        e?.response?.data ||
        "Save failed";
      toast.error(typeof msg === "string" ? msg : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal show onHide={onClose} size="lg" centered backdrop="static">
      <Modal.Header closeButton>
        <Modal.Title>
          Credentials — {apiDisplayName(row)}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {/* Amadeus stores here for reference only — the SOAP client still
            authenticates from amadeus.api.* in application.properties. Say so
            on screen rather than in a code comment: an admin who changes a
            value here and sees "saved" would otherwise reasonably assume the
            next flight search uses it. */}
        {row.apiCode?.toUpperCase() === "AMADEUS" && (
          <div className="alert alert-warning py-2 px-3 mb-3" role="alert">
            <strong>Reference only.</strong> Flight calls authenticate from{" "}
            <code>amadeus.api.*</code> in the backend configuration, not from
            this form. Saving here records the credentials but does not change
            which Amadeus account is used — update the server configuration as
            well.
          </div>
        )}
        {loading ? (
          <div className="text-center py-4">
            <Spinner animation="border" size="sm" className="me-2" />
            Loading credentials…
          </div>
        ) : schema.length === 0 ? (
          <div className="text-muted py-3">
            No external credentials to configure for this API.
          </div>
        ) : (
          <Tab.Container
            activeKey={env}
            onSelect={(k) => k && setEnv(k)}
          >
            <Nav variant="tabs" className="mb-3">
              {["TEST", "LIVE"].map((thisEnv) => (
                <Nav.Item key={thisEnv}>
                  <Nav.Link eventKey={thisEnv}>
                    {thisEnv === "TEST" ? "Test" : "Live"}
                    <Badge
                      bg={existing[thisEnv] ? "success" : "secondary"}
                      className="ms-2 fw-normal"
                      style={{ fontSize: 10 }}
                    >
                      {existing[thisEnv] ? "Configured" : "Not set"}
                    </Badge>
                  </Nav.Link>
                </Nav.Item>
              ))}
            </Nav>
            <div className="text-muted small mb-3">
              Test and Live are stored separately — saving one never touches the
              other. Fields showing <code>{MASK}</code> keep their saved value;
              clear a field to remove it.
            </div>
            <Tab.Content>
              {["TEST", "LIVE"].map((thisEnv) => (
                <Tab.Pane key={thisEnv} eventKey={thisEnv}>
                  <Row className="g-3">
                    {schema.map((field) => {
                      const isPassword = field.type === "password";
                      const fieldId = `${thisEnv}:${field.key}`;
                      const isShown = shownFields.has(fieldId);
                      const control = (
                        <Form.Control
                          type={isPassword && !isShown ? "password" : "text"}
                          value={values[thisEnv]?.[field.key] ?? ""}
                          placeholder={
                            values[thisEnv]?.[field.key] === MASK
                              ? "Leave to keep existing"
                              : ""
                          }
                          onChange={(e) =>
                            patchField(thisEnv, field.key, e.target.value)
                          }
                          disabled={saving}
                        />
                      );
                      return (
                        <Col md={6} key={field.key}>
                          <Form.Group>
                            <Form.Label className="fw-semibold small">
                              {field.label}
                            </Form.Label>
                            {isPassword ? (
                              <InputGroup>
                                {control}
                                <Button
                                  variant="outline-secondary"
                                  type="button"
                                  onClick={() => toggleShown(fieldId, thisEnv)}
                                  disabled={saving}
                                  aria-label={
                                    isShown ? "Hide value" : "Show value"
                                  }
                                  title={isShown ? "Hide" : "Show"}
                                  tabIndex={-1}
                                >
                                  {isShown ? <FaEyeSlash /> : <FaEye />}
                                </Button>
                              </InputGroup>
                            ) : (
                              control
                            )}
                          </Form.Group>
                        </Col>
                      );
                    })}
                  </Row>
                </Tab.Pane>
              ))}
            </Tab.Content>
          </Tab.Container>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        {schema.length > 0 && (
          <Button className="btn-green" onClick={save} disabled={saving || loading}>
            {saving ? "Saving…" : `Save ${env} credentials`}
          </Button>
        )}
      </Modal.Footer>
    </Modal>
  );
}
