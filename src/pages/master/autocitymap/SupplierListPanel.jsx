import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Form, Modal, Spinner, Table } from "react-bootstrap";
import Swal from "sweetalert2";
import toast from "react-hot-toast";
import axiosInstance from "../../../components/AxiosInstance";
import { ACM_API, errorText, fmtDate, fmtNumber, providerLabel, useDebounced, usePagedList } from "./acmShared";
import { FilterBar, Pager } from "./AcmParts";

const S = `${ACM_API}/supplier-lists`;

const RUN_TONE = {
  CHECKING: "run", CHECKED: "ok", CHECK_FAILED: "bad", ADDING: "run", ADDED: "ok", ADDED_WITH_ERRORS: "warn",
  UNDOING: "run", UNDONE: "idle", UNDONE_WITH_ERRORS: "warn", STOPPED: "warn", INTERRUPTED: "warn",
};
const ACTIVE = ["CHECKING", "ADDING", "UNDOING"];
// runs that may still hold added rows (the server refuses an undo with nothing left)
const UNDOABLE = ["ADDED", "ADDED_WITH_ERRORS", "UNDONE_WITH_ERRORS", "STOPPED", "INTERRUPTED"];

const ITEM_STATUS = [
  ["", "Every status"], ["MISSING", "Missing (to add)"], ["ADDED", "Added"], ["ALREADY_PRESENT", "Already present"],
  ["SKIPPED", "Skipped"], ["FAILED", "Failed"], ["UNDONE", "Undone"], ["KEPT", "Kept by undo"],
];
const ITEM_TONE = { MISSING: "warn", ADDED: "ok", ALREADY_PRESENT: "idle", SKIPPED: "idle", FAILED: "bad", UNDONE: "idle", KEPT: "warn" };
const KINDS = [["", "Countries and cities"], ["COUNTRY", "Countries"], ["CITY", "Cities"]];

const runLabel = (s) => (s || "").replace(/_/g, " ").toLowerCase();

/** provider → { MISSING: n, ADDED: n, ... } summed over countries and cities, plus per kind. */
const countsOf = (counts, provider) => {
  const byKind = (counts || {})[provider] || {};
  const total = {};
  Object.values(byKind).forEach((byStatus) => Object.entries(byStatus || {}).forEach(([st, n]) => {
    total[st] = (total[st] || 0) + n;
  }));
  const kind = (k, st) => ((byKind[k] || {})[st] || 0);
  return { total, kind };
};

/**
 * Supplier countries & cities: a section of the Automated City Mapping page. Finds the countries and
 * cities each supplier has that our supplier lists (the Platform Country / Platform City dropdowns of
 * City Mapping) lack, and adds them. Nothing existing is changed; every added row can be undone.
 */
export default function SupplierListPanel({ active, onChanged }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [confirming, setConfirming] = useState(null); // { kind: "ADD" | "UNDO", run }
  const wasRunning = useRef(false);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const latest = status?.latest || null;
  const running = !!status?.running || ACTIVE.includes(latest?.status);
  const suppliers = status?.suppliers || [];

  const loadStatus = useCallback(async () => {
    try {
      const res = await axiosInstance.get(`${S}/status`, { timeout: 30000 });
      setStatus(res.data);
      setError(null);
    } catch (err) {
      setError(errorText(err, "The supplier list status could not be loaded."));
    }
  }, []);

  useEffect(() => {
    if (active) loadStatus();
  }, [active, loadStatus]);

  useEffect(() => {
    if (!active || !running) return undefined;
    const id = setInterval(loadStatus, 3000);
    return () => clearInterval(id);
  }, [active, running, loadStatus]);

  useEffect(() => {
    if (wasRunning.current && !running) {
      setReloadKey((k) => k + 1);
      changed.current();
    }
    wasRunning.current = running;
  }, [running]);

  // every supplier that can be checked now is ticked the first time the list arrives
  useEffect(() => {
    if (selected === null && suppliers.length > 0) {
      setSelected(suppliers.filter((s) => s.available).map((s) => s.provider));
    }
  }, [suppliers, selected]);

  const chosen = selected || [];
  const toggle = (p) => setSelected((cur) => ((cur || []).includes(p) ? (cur || []).filter((x) => x !== p) : [...(cur || []), p]));
  const toggleAll = (on) => setSelected(on ? suppliers.filter((s) => s.available).map((s) => s.provider) : []);

  const post = async (url, body, okText, failText) => {
    setBusy(true);
    try {
      const res = await axiosInstance.post(url, body, { timeout: 60000 });
      toast.success(res.data?.message || okText);
      await loadStatus();
      return res.data;
    } catch (err) {
      toast.error(errorText(err, failText));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const names = chosen.map(providerLabel).join(", ");

  const findAndAdd = async () => {
    const ok = await Swal.fire({
      title: "Find and add missing countries & cities?",
      html: `Checks <b>${names}</b> and adds every country and city they have that our supplier lists lack.<br/><br/>`
        + "Existing rows are never changed. Each added row is logged and can be undone.",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Find & add",
    });
    if (!ok.isConfirmed) return;
    await post(`${S}/check`, { providers: chosen, autoAdd: true }, "Started.", "The run could not be started.");
  };

  const checkOnly = () => post(`${S}/check`, { providers: chosen, autoAdd: false }, "Check started.", "The check could not be started.");
  const stop = () => post(`${S}/stop`, {}, "Stopping.", "The job could not be stopped.");

  const rateHawkImport = async () => {
    const ok = await Swal.fire({
      title: "Start the RateHawk full import?",
      html: "RateHawk's countries and cities come with its hotels. The full import downloads RateHawk's complete hotel dump "
        + "(large; it can take a long time) and adds what is missing.",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Start import",
    });
    if (!ok.isConfirmed) return;
    await post(`${S}/ratehawk/full-import`, {}, "Started.", "The RateHawk import could not be started.");
  };

  const summary = latest?.summary?.suppliers || {};
  const counts = latest?.counts || {};
  const missingLeft = latest?.missingLeft || 0;
  const addedRows = latest?.addedRows || 0;
  const canAdd = latest && !running && missingLeft > 0;
  const canUndo = latest && !running && addedRows > 0;
  const rh = status?.ratehawk;
  const earlier = (status?.recent || []).filter((r) => latest && r.id !== latest.id && UNDOABLE.includes(r.status));

  return (
    <div className="acm-dedup">
      <div className="acm-dedup-head">
        <div>
          <h6 className="mb-1">Supplier countries &amp; cities</h6>
          <p className="acm-hint mb-0">
            Adds the countries and cities a supplier has that are missing from our supplier lists, the lists behind the Platform Country and
            Platform City dropdowns of City Mapping. A check only reads. Adding writes only rows that are not there yet: an existing row is
            never changed or removed. Every added row is logged with the run and can be undone. New supplier cities are then picked up by the
            automated mapping.
          </p>
        </div>
        <div className="acm-dedup-actions">
          <Button size="sm" variant="primary" onClick={findAndAdd} disabled={busy || running || chosen.length === 0}
            title={chosen.length === 0 ? "Tick at least one supplier" : "Check the ticked suppliers, then add what is missing"}>
            <i className="fas fa-cloud-download-alt me-1" aria-hidden="true"></i>Find &amp; add missing
          </Button>
          <Button size="sm" variant="outline-primary" onClick={checkOnly} disabled={busy || running || chosen.length === 0}>
            <i className="fas fa-search me-1" aria-hidden="true"></i>Check only
          </Button>
          <Button size="sm" variant="outline-primary" onClick={() => setConfirming({ kind: "ADD", run: latest })} disabled={busy || !canAdd}
            title={!canAdd ? "Nothing found missing by the latest check" : ""}>
            <i className="fas fa-plus me-1" aria-hidden="true"></i>Add {canAdd ? fmtNumber(missingLeft) : ""} missing
          </Button>
          {running && (
            <Button size="sm" variant="outline-secondary" onClick={stop} disabled={busy || status?.stopRequested}>
              <i className="fas fa-stop me-1" aria-hidden="true"></i>{status?.stopRequested ? "Stopping…" : "Stop"}
            </Button>
          )}
          {canUndo && (
            <Button size="sm" variant="outline-secondary" onClick={() => setConfirming({ kind: "UNDO", run: latest })} disabled={busy}>
              <i className="fas fa-undo me-1" aria-hidden="true"></i>Undo run #{latest.id}
            </Button>
          )}
        </div>
      </div>

      {error && <Alert variant="danger" className="small py-2">{error}</Alert>}
      {!status && !error && <div className="acm-empty"><Spinner animation="border" size="sm" className="me-2" />Loading…</div>}

      {latest && (
        <div className="acm-dedup-run">
          <span className={`acm-tag tone-${RUN_TONE[latest.status] || "idle"}`}>{runLabel(latest.status)}</span>
          <span className="small">
            Run #{latest.id} · started {fmtDate(latest.startedAt)} by {latest.startedBy}
            {latest.autoAdd && " (find & add)"}
            {latest.addFinishedAt && <> · added {fmtDate(latest.addFinishedAt)} by {latest.addedBy}</>}
            {latest.undoFinishedAt && <> · undone {fmtDate(latest.undoFinishedAt)} by {latest.undoneBy}</>}
          </span>
        </div>
      )}
      {running && latest && (
        <div className="acm-dedup-progress">
          <Spinner animation="border" size="sm" className="me-2" />
          {latest.phase || "Working"}
          {latest.progressTotal > 0 && <> · {fmtNumber(latest.progressDone)} of {fmtNumber(latest.progressTotal)}</>}
          {latest.progressTotal > 0 && (
            <div className="acm-progress mt-2">
              <span style={{ width: `${Math.min(100, (100 * latest.progressDone) / latest.progressTotal)}%` }}></span>
            </div>
          )}
        </div>
      )}
      {latest?.error && <Alert variant="warning" className="small py-2">{latest.error}</Alert>}

      {suppliers.length > 0 && (
        <div className="acm-table-wrap mb-3">
          <Table size="sm" className="acm-table mb-0">
            <thead>
              <tr>
                <th>
                  <Form.Check type="checkbox" aria-label="Tick every supplier" disabled={running}
                    checked={chosen.length > 0 && chosen.length === suppliers.filter((s) => s.available).length}
                    onChange={(e) => toggleAll(e.target.checked)} />
                </th>
                <th>Supplier</th>
                <th className="text-end">Our countries</th>
                <th className="text-end">Our cities</th>
                <th className="text-end">Supplier has</th>
                <th className="text-end">Missing</th>
                <th className="text-end">Added</th>
                <th className="text-end">Skipped / failed</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => {
                const sum = summary[s.provider];
                const c = countsOf(counts, s.provider);
                const missing = c.total.MISSING || 0;
                const added = c.total.ADDED || 0;
                const skipped = (c.total.SKIPPED || 0) + (c.total.FAILED || 0);
                return (
                  <tr key={s.provider} className={s.available ? "" : "acm-muted"}>
                    <td>
                      <Form.Check type="checkbox" aria-label={`Tick ${providerLabel(s.provider)}`} disabled={running || !s.available}
                        checked={chosen.includes(s.provider)} onChange={() => toggle(s.provider)} />
                    </td>
                    <td>
                      <div className="fw-semibold">{providerLabel(s.provider)}</div>
                      <div className="acm-muted small">{s.source}</div>
                    </td>
                    <td className="text-end">{s.storesCountries ? fmtNumber(s.ourCountries) : <span title="Countries live on their cities">{fmtNumber(s.ourCountries)}*</span>}</td>
                    <td className="text-end">{fmtNumber(s.ourCities)}</td>
                    <td className="text-end small">
                      {sum?.status === "CHECKED"
                        ? <>{fmtNumber(sum.supplierCountries)} countries<br />{fmtNumber(sum.supplierCities)} cities</>
                        : "—"}
                    </td>
                    <td className="text-end small">
                      {sum?.status === "CHECKED" || missing > 0
                        ? <>{fmtNumber(c.kind("COUNTRY", "MISSING"))} countries<br />{fmtNumber(c.kind("CITY", "MISSING"))} cities</>
                        : "—"}
                    </td>
                    <td className="text-end small">
                      {added > 0 || c.total.UNDONE || c.total.KEPT
                        ? <>
                          {fmtNumber(c.kind("COUNTRY", "ADDED"))} countries<br />{fmtNumber(c.kind("CITY", "ADDED"))} cities
                          {(c.total.UNDONE || 0) > 0 && <div className="acm-muted">{fmtNumber(c.total.UNDONE)} undone</div>}
                          {(c.total.KEPT || 0) > 0 && <div className="acm-muted">{fmtNumber(c.total.KEPT)} kept by undo</div>}
                        </>
                        : "—"}
                    </td>
                    <td className="text-end">{skipped > 0 ? fmtNumber(skipped) : "—"}</td>
                    <td className="small">
                      {!s.available && <div>{s.reason}</div>}
                      {sum?.status === "UNAVAILABLE" && s.available && <div>{sum.error}</div>}
                      {sum?.status === "FAILED" && <div className="text-danger">Check failed: {sum.error}</div>}
                      {missing > 0 && !running && <div>{fmtNumber(missing)} to add.</div>}
                      {(sum?.notes || []).map((n) => <div key={n} className="acm-muted">{n}</div>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {suppliers.some((s) => !s.storesCountries) && (
            <div className="acm-muted small px-2 py-1">* GoGlobal keeps no country rows of their own: a missing country comes in with its cities.</div>
          )}
        </div>
      )}

      {rh && (
        <div className="acm-dedup-run">
          <span className={`acm-tag tone-${rh.running ? "run" : rh.available ? "ok" : "idle"}`}>{providerLabel("ratehawk")}</span>
          <span className="small">
            {fmtNumber(rh.ourCountries)} countries · {fmtNumber(rh.ourCities)} cities in our list. {rh.explanation}
            {rh.lastFullUpdate && <> Last full import {fmtDate(rh.lastFullUpdate)}.</>}
            {rh.running && <> An import is running now.</>}
            {!rh.available && rh.reason && <> {rh.reason}</>}
          </span>
          <Button size="sm" variant="outline-secondary" onClick={rateHawkImport} disabled={busy || !rh.available || rh.running}>
            <i className="fas fa-file-import me-1" aria-hidden="true"></i>Start RateHawk full import
          </Button>
        </div>
      )}
      {(status?.notApplicable || []).length > 0 && (
        <p className="acm-hint">
          Not needed for {status.notApplicable.map((n) => providerLabel(n.provider)).join(" and ")}: {status.notApplicable[0].reason}
        </p>
      )}

      {!latest && status && (
        <div className="acm-empty">No check yet. Tick the suppliers and press Find &amp; add missing, or Check only to see what is missing first.</div>
      )}

      {latest && !["CHECKING"].includes(latest.status) && (
        <ItemsList run={latest} active={active} reloadKey={reloadKey} />
      )}

      {earlier.length > 0 && !running && (
        <div className="mt-3">
          <div className="acm-label">Earlier runs</div>
          {earlier.map((r) => (
            <div key={r.id} className="acm-dedup-run">
              <span className={`acm-tag tone-${RUN_TONE[r.status] || "idle"}`}>{runLabel(r.status)}</span>
              <span className="small">Run #{r.id} · {fmtDate(r.startedAt)} by {r.startedBy}</span>
              <Button size="sm" variant="link" className="p-0 acm-link" disabled={busy} onClick={() => setConfirming({ kind: "UNDO", run: r })}>
                Undo run #{r.id}
              </Button>
            </div>
          ))}
        </div>
      )}

      {confirming && (
        <ConfirmDialog kind={confirming.kind} run={confirming.run} missing={missingLeft} onHide={() => setConfirming(null)}
          onStarted={async () => {
            setConfirming(null);
            await loadStatus();
          }} />
      )}
    </div>
  );
}

function ItemsList({ run, active, reloadKey }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 350);
  const [provider, setProvider] = useState("");
  const [kind, setKind] = useState("");
  const [itemStatus, setItemStatus] = useState("");
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  useEffect(() => setPage(0), [dq, provider, kind, itemStatus, size, run.id]);
  const { page: data, loading, error } = usePagedList(`/supplier-lists/runs/${run.id}/items`,
    { provider, kind, status: itemStatus, q: dq, page, size }, active, `${reloadKey}-${run.status}`);
  const rows = data?.content || [];
  return (
    <div>
      <div className="acm-label mb-1">Rows found by run #{run.id}</div>
      <FilterBar q={q} onQ={setQ} placeholder="Search name, country, supplier id or code…" provider={provider} onProvider={setProvider}
        providers={run.providers} status={itemStatus} onStatus={setItemStatus} statusOptions={ITEM_STATUS}>
        <Form.Select size="sm" className="acm-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Countries or cities">
          {KINDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Form.Select>
        {loading && <Spinner animation="border" size="sm" className="ms-1" />}
      </FilterBar>
      {error && <Alert variant="danger" className="small py-2">{error}</Alert>}
      <div className="acm-table-wrap">
        <Table hover size="sm" className="acm-table mb-0">
          <thead>
            <tr>
              <th>Supplier</th>
              <th>Type</th>
              <th>Supplier id</th>
              <th>Name</th>
              <th>Country</th>
              <th>Status</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} className="acm-muted text-center py-3">{loading ? "Loading…" : "Nothing missing for these filters."}</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{providerLabel(r.provider)}</td>
                <td>{r.kind === "COUNTRY" ? "Country" : "City"}</td>
                <td className="small">
                  {r.key}
                  {r.code && r.code !== r.key && <div className="acm-muted">code {r.code}</div>}
                </td>
                <td>{r.name || <span className="acm-muted">no name</span>}</td>
                <td className="small">
                  {r.kind === "CITY" ? <>{r.countryName || "—"}{r.countryIso && <span className="acm-muted"> ({r.countryIso})</span>}</> : r.countryIso || "—"}
                </td>
                <td>
                  <span className={`acm-tag tone-${ITEM_TONE[r.status] || "idle"}`}>{runLabel(r.status)}</span>
                  {r.addedAt && <div className="acm-muted small">{fmtDate(r.addedAt)}</div>}
                </td>
                <td className="small">{r.reason || "—"}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      <Pager data={data} page={page} size={size} onPage={setPage} onSize={setSize} disabled={loading} />
    </div>
  );
}

function ConfirmDialog({ kind, run, missing, onHide, onStarted }) {
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const isAdd = kind === "ADD";
  const start = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = isAdd
        ? await axiosInstance.post(`${S}/runs/${run.id}/add`, { providers: [], confirm })
        : await axiosInstance.post(`${S}/runs/${run.id}/undo`, { confirm });
      toast.success(res.data?.message || (isAdd ? "Adding started." : "Undo started."));
      onStarted();
    } catch (err) {
      setError(errorText(err, isAdd ? "Adding could not be started." : "The undo could not be started."));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal show onHide={saving ? undefined : onHide} centered backdrop="static" className="acm-modal">
      <Modal.Header closeButton={!saving}>
        <Modal.Title as="h5">{isAdd ? `Add the missing rows of run #${run.id}` : `Undo run #${run.id}`}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {isAdd ? (
          <p className="small">
            Adds the {fmtNumber(missing)} countries and cities this check found missing to the supplier lists, countries first. A row someone
            added meanwhile is left as it is. Nothing existing is changed or removed, and every added row can be undone.
          </p>
        ) : (
          <p className="small">
            Removes the countries and cities this run added to the supplier lists, cities first. A row that a city mapping, a supplier hotel or
            a link uses by now is kept and listed with the reason.
          </p>
        )}
        <Form.Group>
          <Form.Label className="acm-label">Type {kind} to confirm</Form.Label>
          <Form.Control size="sm" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={kind} autoComplete="off" />
        </Form.Group>
        {error && <Alert variant="danger" className="small py-2 mt-3 mb-0">{error}</Alert>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="light" size="sm" onClick={onHide} disabled={saving}>Cancel</Button>
        <Button variant={isAdd ? "primary" : "warning"} size="sm" onClick={start} disabled={saving || confirm.trim() !== kind}>
          {saving ? <Spinner animation="border" size="sm" /> : isAdd ? "Add" : "Undo"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
