import React, { useEffect, useRef, useState } from "react";
import { Col, Form, Row } from "react-bootstrap";
import Select from "react-select";
import { fetchCountryOptions } from "../../../utils/countryOptions";
import { expiresWithinSixMonths } from "../../../utils/flightTravelDocs";

const selectStyles = (invalid) => ({
  menuPortal: (base) => ({ ...base, zIndex: 9999 }),
  control: (base) => ({
    ...base,
    borderColor: invalid ? "var(--bs-danger)" : "var(--bs-border-color)",
  }),
});

/** Countries without a two-letter code cannot be sent to the airline, so they are not offered. */
const withCode = (options) => options.filter((o) => /^[A-Za-z]{2}$/.test(o.code || ""));

/** Typing two or more letters searches the country master, as on the flight search page. */
const CountrySelect = ({ label, value, onChange, error, required, field, defaults }) => {
  const [found, setFound] = useState(null);
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onInputChange = (text) => {
    clearTimeout(timer.current);
    const query = text.trim();
    if (query.length < 2) {
      setFound(null);
      return;
    }
    timer.current = setTimeout(async () => {
      setLoading(true);
      try {
        setFound(withCode(await fetchCountryOptions(query)));
      } catch {
        setFound([]);
      } finally {
        setLoading(false);
      }
    }, 300);
  };

  return (
    <div data-field={field}>
      <Form.Label className="small fw-semibold" htmlFor={field}>
        {label} {required && <span className="text-danger">*</span>}
      </Form.Label>
      <Select
        inputId={field}
        options={found || withCode(defaults)}
        value={value}
        onChange={onChange}
        onInputChange={onInputChange}
        isLoading={loading}
        placeholder="Select country"
        isClearable
        menuPortalTarget={document.body}
        styles={selectStyles(!!error)}
      />
      {error && <div className="text-danger small mt-1">{error}</div>}
    </div>
  );
};

/**
 * Passport and frequent flyer fields of one passenger. The passport goes to
 * the airline with the booking, so it is asked for only on trips that need it.
 */
const FlightTravelDocFields = ({ idx, p, err, setField, required, tripEnd, countries }) => {
  const id = (key) => `${idx}.${key}`;
  const text = (key, label, props = {}) => (
    <>
      <Form.Label className="small fw-semibold" htmlFor={id(key)}>
        {label} {props.required && <span className="text-danger">*</span>}
      </Form.Label>
      <Form.Control
        id={id(key)}
        data-field={id(key)}
        type={props.type || "text"}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        min={props.min}
        autoComplete="off"
        value={p[key]}
        onChange={(e) =>
          setField(idx, key, props.type === "date" ? e.target.value : e.target.value.toUpperCase())
        }
        isInvalid={!!err(key)}
      />
      <Form.Control.Feedback type="invalid">{err(key)}</Form.Control.Feedback>
    </>
  );

  return (
    <div className="border-top mt-3 pt-3">
      <div className="fw-semibold mb-1">Passport and travel details</div>
      <div className="text-muted small mb-3">
        {required
          ? "This is an international trip, so the airline needs every traveller's passport. Enter the name above exactly as the passport shows it."
          : "This trip stays in one country, so a passport is optional. If you enter one, fill in all four passport fields."}
      </div>

      <Row className="g-3 mb-2">
        <Col md={6}>
          <CountrySelect
            label="Nationality"
            field={id("nationality")}
            value={p.nationality}
            onChange={(o) => setField(idx, "nationality", o)}
            error={err("nationality")}
            required={required}
            defaults={countries}
          />
        </Col>
        <Col md={6}>
          <CountrySelect
            label="Passport Issuing Country"
            field={id("passportIssuingCountry")}
            value={p.passportIssuingCountry}
            onChange={(o) => setField(idx, "passportIssuingCountry", o)}
            error={err("passportIssuingCountry")}
            required={required}
            defaults={countries}
          />
        </Col>
      </Row>

      <Row className="g-3 mb-2">
        <Col md={6}>
          {text("passportNumber", "Passport Number", {
            required,
            maxLength: 20,
            placeholder: "As printed on the passport",
          })}
        </Col>
        <Col md={6}>
          {text("passportExpiryDate", "Passport Expiry Date", {
            required,
            type: "date",
            min: tripEnd || undefined,
          })}
          {expiresWithinSixMonths(p.passportExpiryDate, tripEnd) && (
            <div className="text-muted small mt-1">
              Less than six months left after the trip. Many countries refuse entry, so check the
              destination's rules.
            </div>
          )}
        </Col>
      </Row>

      <Row className="g-3">
        <Col md={6}>
          {text("frequentFlyerAirline", "Frequent Flyer Airline", {
            maxLength: 2,
            placeholder: "Airline code, e.g. EK (optional)",
          })}
        </Col>
        <Col md={6}>
          {text("frequentFlyerNumber", "Frequent Flyer Number", {
            maxLength: 30,
            placeholder: "Membership number (optional)",
          })}
        </Col>
      </Row>
    </div>
  );
};

export default FlightTravelDocFields;
