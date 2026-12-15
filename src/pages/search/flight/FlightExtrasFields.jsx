import React from "react";
import { Button, Col, Form, Row } from "react-bootstrap";
import { SEAT_NUMBER, choiceAt, extraField, servicesFor } from "../../../utils/flightExtras";

const LABELS = { seat: "Seat", meal: "Meal", assistance: "Assistance" };
const NO_CHOICE = { seat: "No preference", meal: "No special meal", assistance: "None" };

/**
 * Seat, meal and assistance of every passenger on every flight. Used for a
 * new booking and for asking for more on an existing one.
 *
 * @param passengers [{ label, type }], in booking order
 * @param flights    [{ label, closed }]; a closed flight cannot be changed any more
 */
const FlightExtrasFields = ({
  services,
  passengers,
  flights,
  choices,
  errors = {},
  setChoice,
  copyToAll,
  disabled,
}) => {
  const select = (passenger, flight, kind, type, closed) => {
    const options = servicesFor(services, kind, type);
    if (!options.length) return null;
    const id = extraField(passenger, flight, kind);
    return (
      <Col md={4} key={kind}>
        <Form.Label className="small fw-semibold" htmlFor={id}>
          {LABELS[kind]}
        </Form.Label>
        <Form.Select
          id={id}
          value={choiceAt(choices, passenger, flight)[kind] || ""}
          onChange={(e) => setChoice(passenger, flight, kind, e.target.value)}
          disabled={disabled || closed}
        >
          <option value="">{NO_CHOICE[kind]}</option>
          {options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
        </Form.Select>
      </Col>
    );
  };

  const text = (passenger, flight, key, label, props) => {
    const id = extraField(passenger, flight, key);
    return (
      <Col md={props.width} key={key}>
        <Form.Label className="small fw-semibold" htmlFor={id}>
          {label} <span className="text-danger">*</span>
        </Form.Label>
        <Form.Control
          id={id}
          data-field={id}
          value={choiceAt(choices, passenger, flight)[key] || ""}
          onChange={(e) => setChoice(passenger, flight, key, props.format(e.target.value))}
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          autoComplete="off"
          isInvalid={!!errors[id]}
          disabled={disabled}
        />
        <Form.Control.Feedback type="invalid">{errors[id]}</Form.Control.Feedback>
      </Col>
    );
  };

  return passengers.map((p, passenger) => (
    <div key={passenger} className={passenger ? "border-top pt-3 mt-3" : ""}>
      <div className="d-flex justify-content-between align-items-center mb-1">
        <div className="fw-semibold">{p.label}</div>
        {copyToAll && flights.length > 1 && (
          <Button
            variant="link"
            size="sm"
            className="p-0"
            onClick={() => copyToAll(passenger)}
            disabled={disabled}
          >
            Use the first flight&apos;s choices for all flights
          </Button>
        )}
      </div>
      {flights.map((f, flight) => {
        const choice = choiceAt(choices, passenger, flight);
        const note = services.find((s) => s.code === choice.assistance)?.note;
        return (
          <div key={flight} className="mb-3">
            <div className="text-muted small mb-1">
              {f.label}
              {f.closed && ", already departed"}
            </div>
            <Row className="g-2">
              {["seat", "meal", "assistance"].map((kind) =>
                select(passenger, flight, kind, p.type, f.closed),
              )}
              {choice.seat === SEAT_NUMBER &&
                text(passenger, flight, "seatNumber", "Seat number", {
                  width: 4,
                  maxLength: 4,
                  placeholder: "e.g. 12A",
                  format: (v) => v.toUpperCase(),
                })}
              {note &&
                text(passenger, flight, "note", "Help needed", {
                  width: 8,
                  maxLength: 60,
                  placeholder: note,
                  format: (v) => v,
                })}
            </Row>
          </div>
        );
      })}
    </div>
  ));
};

export default FlightExtrasFields;
