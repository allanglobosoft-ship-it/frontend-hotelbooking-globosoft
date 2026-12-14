import React, { useEffect, useState } from "react";
import { Modal, Button, Form, Row, Col, Spinner } from "react-bootstrap";
import { FaFileExcel } from "react-icons/fa";

// From / To date popup behind the All Bookings page's Excel button. It only
// collects and checks the dates — the page fetches the rows and builds the
// file (onDownload).
const AllBookingsExportModal = ({
  show,
  onHide,
  onDownload,
  downloading,
  initialFrom,
  initialTo,
  activeFilters,
}) => {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [errors, setErrors] = useState({});

  // Start from the page's Time Period each time the popup opens.
  useEffect(() => {
    if (!show) return;
    setFromDate(initialFrom || "");
    setToDate(initialTo || "");
    setErrors({});
  }, [show, initialFrom, initialTo]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (downloading) return;
    const found = {};
    if (!fromDate) found.fromDate = "Please choose the From date";
    if (!toDate) found.toDate = "Please choose the To date";
    if (fromDate && toDate && toDate < fromDate) {
      found.toDate = "To date cannot be before From date";
    }
    setErrors(found);
    if (Object.keys(found).length === 0) onDownload(fromDate, toDate);
  };

  const openPicker = (e) => {
    try {
      e.target.showPicker?.();
    } catch {
      // The browser refused to open it; typing a date still works.
    }
  };

  return (
    <Modal
      show={show}
      onHide={() => !downloading && onHide()}
      centered
      backdrop={downloading ? "static" : true}
      keyboard={!downloading}
    >
      <Form noValidate onSubmit={handleSubmit}>
        <Modal.Header closeButton={!downloading}>
          <Modal.Title className="fw-bold d-flex align-items-center fs-5">
            <FaFileExcel className="me-2 text-success" />
            <span>Download Bookings</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="text-muted small mb-3">
            Choose the dates to download. Every booking with a Book Date between
            them is included.
          </p>
          <Row className="g-3">
            <Col xs={12} sm={6}>
              <Form.Group controlId="ablExportFrom">
                <Form.Label className="fw-semibold small mb-1">From Date</Form.Label>
                <Form.Control
                  type="date"
                  value={fromDate}
                  disabled={downloading}
                  isInvalid={Boolean(errors.fromDate)}
                  onClick={openPicker}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setErrors({});
                  }}
                />
                <Form.Control.Feedback type="invalid">{errors.fromDate}</Form.Control.Feedback>
              </Form.Group>
            </Col>
            <Col xs={12} sm={6}>
              <Form.Group controlId="ablExportTo">
                <Form.Label className="fw-semibold small mb-1">To Date</Form.Label>
                <Form.Control
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  disabled={downloading}
                  isInvalid={Boolean(errors.toDate)}
                  onClick={openPicker}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setErrors({});
                  }}
                />
                <Form.Control.Feedback type="invalid">{errors.toDate}</Form.Control.Feedback>
              </Form.Group>
            </Col>
          </Row>
          {/* Filters set on the page narrow the file too — say so, so a
              shorter file is never a surprise. */}
          {activeFilters.length > 0 && (
            <div className="small text-muted mt-3">
              The filters on the page also apply:{" "}
              <span className="fw-semibold text-dark">{activeFilters.join(", ")}</span>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button type="button" variant="secondary" onClick={onHide} disabled={downloading}>
            Cancel
          </Button>
          <Button type="submit" variant="success" disabled={downloading}>
            {downloading ? (
              <>
                <Spinner animation="border" size="sm" className="me-2" />
                Downloading...
              </>
            ) : (
              <>
                <FaFileExcel className="me-2" />
                Download
              </>
            )}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
};

export default AllBookingsExportModal;
