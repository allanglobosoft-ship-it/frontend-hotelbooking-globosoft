import React, { useEffect, useState } from "react";
import { Alert, Badge, Button, Spinner } from "react-bootstrap";
import { FaPlus, FaSyncAlt, FaTrash } from "react-icons/fa";
import axiosInstance from "../../components/AxiosInstance";
import FlightExtrasFields from "../search/flight/FlightExtrasFields";
import {
  canRemove,
  copyToAllFlights,
  extraStatus,
  extrasErrors,
  extrasPayload,
  isUnsent,
  withChoice,
} from "../../utils/flightExtras";

// Reading the booking, changing it and reading it again can take Amadeus a while.
const AMADEUS_TIMEOUT = { timeout: 120000 };

/**
 * Seats, meals, assistance and add-ons of a saved flight booking, with the
 * airline's answers. More can be asked for, and taken off again, until the
 * booking is cancelled.
 */
const FlightBookingExtras = ({ bookingId, formatMoney }) => {
  const base = `/api/amadeus/flight-extras/bookings/${bookingId}`;
  const [view, setView] = useState(null);
  const [services, setServices] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [removing, setRemoving] = useState(null); // extraId waiting for "yes"
  const [choices, setChoices] = useState(null); // null while the form is closed
  const [errors, setErrors] = useState({});

  const run = async (request) => {
    setBusy(true);
    setError(null);
    try {
      const res = await request();
      setView(res.data);
      return true;
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "No answer came back. Check with the airline before you try again.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setView(null);
    setError(null);
    setChoices(null);
    axiosInstance
      .get(base)
      .then((res) => { if (!cancelled) setView(res.data); })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.response?.data?.message || "The extras could not be loaded.");
        }
      });
    return () => { cancelled = true; };
  }, [base]);

  const openForm = async () => {
    setError(null);
    setErrors({});
    if (!services) {
      setBusy(true);
      try {
        const today = new Date().toISOString().slice(0, 10);
        const res = await axiosInstance.get("/api/amadeus/flight-extras/catalog", {
          params: { departure: today },
        });
        setServices(res.data.services);
      } catch {
        setError("The list of extras could not be loaded. Please try again.");
        return;
      } finally {
        setBusy(false);
      }
    }
    setChoices({});
  };

  const submit = async () => {
    const found = extrasErrors(choices, services);
    setErrors(found);
    if (Object.keys(found).length) return;
    const requests = extrasPayload(choices, view.flights, services);
    if (!requests.length) {
      setError("Choose at least one seat, meal or assistance.");
      return;
    }
    if (await run(() => axiosInstance.post(base, requests, AMADEUS_TIMEOUT))) setChoices(null);
  };

  const remove = async (extraId) => {
    setRemoving(null);
    await run(() => axiosInstance.delete(`${base}/${extraId}`, AMADEUS_TIMEOUT));
  };

  const extras = view?.extras || [];
  const requests = extras.filter((e) => e.kind !== "ADD_ON");
  const unsent = requests.filter(isUnsent).length;
  const flights = (view?.flights || []).map((f) => ({ ...f, closed: f.departed }));
  const canAdd = view?.open && flights.some((f) => !f.closed);

  return (
    <div aria-busy={busy}>
      <div className="d-flex flex-wrap align-items-center justify-content-end gap-2 mb-2">
        {busy && <Spinner animation="border" size="sm" />}
        {view?.open && requests.some((e) => canRemove(e) && !isUnsent(e)) && (
          <Button
            variant="outline-secondary"
            size="sm"
            disabled={busy}
            onClick={() => run(() => axiosInstance.post(`${base}/refresh`, null, AMADEUS_TIMEOUT))}
          >
            <FaSyncAlt className="me-1" /> Check the airline&apos;s answers
          </Button>
        )}
        {view?.open && unsent > 0 && (
          <Button
            variant="outline-primary"
            size="sm"
            disabled={busy}
            onClick={() => run(() => axiosInstance.post(`${base}/send`, null, AMADEUS_TIMEOUT))}
          >
            Send {unsent === 1 ? "the request" : `${unsent} requests`} to the airline
          </Button>
        )}
        {canAdd && !choices && (
          <Button variant="outline-primary" size="sm" disabled={busy} onClick={openForm}>
            <FaPlus className="me-1" /> Ask for more
          </Button>
        )}
      </div>

      {error && (
        <Alert variant="danger" className="small py-2" onClose={() => setError(null)} dismissible>
          {error}
        </Alert>
      )}
      {!view && !error && <Spinner animation="border" size="sm" />}
      {view && extras.length === 0 && !choices && (
        <div className="text-muted small">Nothing was requested for this booking.</div>
      )}

      {extras.map((e) => {
        const status = extraStatus(e.status);
        return (
          <div key={e.extraId} className="d-flex align-items-start gap-2 border-top py-2 small">
            <div className="flex-grow-1">
              <div>
                <strong>{e.label}</strong>
                {e.seatNumber && ` (${e.seatNumber})`}
                {e.quantity > 1 && ` × ${e.quantity}`}
                {e.amount != null && `, ${formatMoney(e.amount, e.currency)}`}
              </div>
              {(e.passengerName || e.flight) && (
                <div className="text-muted">
                  {[e.passengerName, e.flight].filter(Boolean).join(", ")}
                </div>
              )}
              {e.note && <div className="text-muted">{e.note}</div>}
              {e.message && <div className="text-danger">{e.message}</div>}
            </div>
            <Badge bg={status.variant} text={status.text}>
              {status.label}
            </Badge>
            {view.open && canRemove(e) && (
              removing === e.extraId ? (
                <span className="text-nowrap">
                  <Button variant="danger" size="sm" disabled={busy} onClick={() => remove(e.extraId)}>
                    Remove
                  </Button>{" "}
                  <Button variant="light" size="sm" onClick={() => setRemoving(null)}>
                    Keep
                  </Button>
                </span>
              ) : (
                <Button
                  variant="link"
                  size="sm"
                  className="text-danger p-0"
                  aria-label={`Remove ${e.label}`}
                  disabled={busy}
                  onClick={() => setRemoving(e.extraId)}
                >
                  <FaTrash />
                </Button>
              )
            )}
          </div>
        );
      })}

      {choices && (
        <div className="border rounded p-3 mt-2">
          <p className="text-muted small">
            Free requests; the airline decides. Special meals usually need at least 24 hours&apos;
            notice.
          </p>
          <FlightExtrasFields
            services={services}
            passengers={view.passengers.map((p) => ({ label: p.name, type: p.type }))}
            flights={flights}
            choices={choices}
            errors={errors}
            setChoice={(passenger, flight, key, value) => {
              setChoices((prev) => withChoice(prev, passenger, flight, key, value));
              setErrors({});
            }}
            copyToAll={
              flights.some((f) => f.closed)
                ? undefined
                : (passenger) =>
                    setChoices((prev) => copyToAllFlights(prev, passenger, flights.length))
            }
            disabled={busy}
          />
          <div className="d-flex justify-content-end gap-2">
            <Button
              variant="outline-secondary"
              size="sm"
              disabled={busy}
              onClick={() => setChoices(null)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={busy} onClick={submit}>
              {busy ? "Sending…" : "Send to the airline"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default FlightBookingExtras;
