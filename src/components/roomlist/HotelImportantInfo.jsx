import React from "react";
import { Card, Col, Row } from "react-bootstrap";
import { FaInfoCircle } from "react-icons/fa";

/** True when the hotel's `importantInfo` has anything to show. */
export const hasImportantInfo = (info) =>
  !!info &&
  ((info.sections || []).some((s) => (s?.lines || []).length > 0) ||
    (info.notes || []).length > 0);

/**
 * "Hotel policies": the hotel's check-in rules, children / extra-bed terms,
 * meals, internet, parking, pets, deposits and extra fees in plain words,
 * plus the hotel's own notes. The backend sends it on the hotel block as
 * `importantInfo` ({ sections: [{ title, lines }], notes: [] }) — today
 * RateHawk's metapolicy, which RateHawk asks to be shown before booking.
 * Lines are plain text (no HTML). Renders nothing when there is nothing.
 *
 * `compact` is the Room Details pop-up version: a bordered box, two columns,
 * notes scroll inside a short box.
 */
const HotelImportantInfo = ({ info, compact = false }) => {
  if (!hasImportantInfo(info)) return null;
  const sections = (info.sections || []).filter((s) => (s?.lines || []).length > 0);
  const notes = info.notes || [];

  const body = (
    <>
      {sections.length > 0 && (
        <Row className="g-3">
          {sections.map((s, si) => (
            <Col key={`${s.title}-${si}`} xs={12} md={compact ? 6 : 4}>
              <div className="fw-semibold small mb-1">{s.title}</div>
              <ul className="small text-muted mb-0 ps-3">
                {s.lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </Col>
          ))}
        </Row>
      )}
      {notes.length > 0 && (
        <div className={sections.length > 0 ? "mt-3" : ""}>
          <div className="fw-semibold small mb-1">More information from the hotel</div>
          <div
            className="small text-muted"
            style={compact ? { maxHeight: "12rem", overflowY: "auto" } : undefined}
          >
            {notes.map((n, i) => (
              <p key={i} className="mb-1">
                {n}
              </p>
            ))}
          </div>
        </div>
      )}
    </>
  );

  if (compact) {
    return (
      <div className="border rounded p-3 mt-3">
        <div className="fw-semibold mb-2">
          <FaInfoCircle className="text-primary me-2" />
          Hotel policies
        </div>
        {body}
      </div>
    );
  }

  return (
    <Card className="mb-4">
      <Card.Body className="p-4">
        <h6 className="mb-3">
          <FaInfoCircle className="text-primary me-2" />
          Hotel policies
        </h6>
        {body}
      </Card.Body>
    </Card>
  );
};

export default HotelImportantInfo;
