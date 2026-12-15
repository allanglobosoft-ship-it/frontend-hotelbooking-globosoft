import React from "react";
import { Alert, Button, Card, Form, Spinner } from "react-bootstrap";
import { FaConciergeBell, FaUtensils } from "react-icons/fa";
import FlightExtrasFields from "./FlightExtrasFields";

const MAX_QUANTITY = 9;

/**
 * Extras on the flight booking page: free requests to the airline, and our own
 * priced add-ons. `extras` comes from useFlightExtras; everything starts empty.
 */
const FlightExtrasCard = ({ extras, passengers, currency, formatAmount, disabled }) => {
  const { catalogue, loadFailed, reload } = extras;

  if (!catalogue) {
    return (
      <Card className="shadow-sm">
        <Card.Body>
          <h5 className="mb-2">Seats, meals and extras</h5>
          {loadFailed ? (
            <Alert variant="warning" className="mb-0 d-flex align-items-center gap-3">
              <span>
                The extras could not be loaded. You can still book now and ask for a seat or meal
                later, from the booking&apos;s details.
              </span>
              <Button variant="outline-secondary" size="sm" className="text-nowrap" onClick={reload}>
                Try again
              </Button>
            </Alert>
          ) : (
            <Spinner animation="border" size="sm" role="status" aria-label="Loading extras" />
          )}
        </Card.Body>
      </Card>
    );
  }

  return (
    <>
      <Card className="shadow-sm">
        <Card.Body>
          <h5 className="mb-1">
            <FaUtensils className="me-2 text-primary" />
            Seats, meals and assistance <span className="text-muted small">(optional)</span>
          </h5>
          <p className="text-muted small">
            These are free requests. We send them to the airline after the ticket is issued, and the
            airline decides. Its answer appears in the booking&apos;s details. Special meals usually
            need at least 24 hours&apos; notice.
          </p>
          <FlightExtrasFields
            services={catalogue.services}
            passengers={passengers}
            flights={extras.flights}
            choices={extras.choices}
            errors={extras.errors}
            setChoice={extras.setChoice}
            copyToAll={extras.copyToAll}
            disabled={disabled}
          />
        </Card.Body>
      </Card>

      {catalogue.addOns.length > 0 && (
        <Card className="shadow-sm mt-4">
          <Card.Body>
            <h5 className="mb-1">
              <FaConciergeBell className="me-2 text-primary" />
              Add-ons <span className="text-muted small">(optional)</span>
            </h5>
            <p className="text-muted small">
              Arranged by our team and charged together with the ticket.
            </p>
            {catalogue.addOns.map((a) => (
              <div key={a.addonId} className="d-flex align-items-center gap-3 border-top py-2">
                <div className="flex-grow-1">
                  <div className="fw-semibold">{a.name}</div>
                  {a.description && <div className="text-muted small">{a.description}</div>}
                </div>
                <div className="text-nowrap">
                  {currency} {formatAmount(a.unitPrice)}
                </div>
                <Form.Select
                  aria-label={`Quantity of ${a.name}`}
                  className="w-auto"
                  value={extras.quantities[a.addonId] || 0}
                  onChange={(e) => extras.setQuantity(a.addonId, Number(e.target.value))}
                  disabled={disabled}
                >
                  {Array.from({ length: MAX_QUANTITY + 1 }, (_, n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Form.Select>
              </div>
            ))}
          </Card.Body>
        </Card>
      )}
    </>
  );
};

export default FlightExtrasCard;
