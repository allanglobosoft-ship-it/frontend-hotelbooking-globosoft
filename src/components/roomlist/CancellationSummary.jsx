import React from "react";
import { Badge, Table } from "react-bootstrap";
import { FaCheckCircle, FaExclamationCircle, FaTimesCircle } from "react-icons/fa";

const ICONS = {
  success: FaCheckCircle,
  warning: FaExclamationCircle,
  danger: FaTimesCircle,
};

/**
 * A rate's cancellation terms in plain words: one sentence for today, then what
 * cancelling costs from when. `summary` comes from describeCancellation() or
 * describeBooking() (utils/cancellationSummary.js). `title` names the room when
 * the rooms of a booking have different terms.
 */
const CancellationSummary = ({ summary, title }) => {
  if (!summary) return null;
  const Icon = ICONS[summary.tone] || FaExclamationCircle;

  return (
    <div className="mb-4">
      {title && <div className="fw-semibold mb-1">{title}</div>}
      <div className={`alert alert-${summary.tone} py-2 px-3 mb-2`} role="note">
        <div className="fw-semibold d-flex align-items-start">
          <Icon className="me-2 mt-1 flex-shrink-0" />
          <span>{summary.title}</span>
        </div>
        {summary.text && <div className="small mt-1">{summary.text}</div>}
      </div>

      {summary.periods.length > 0 && (
        <Table bordered responsive size="sm" className="mb-2 align-middle">
          <thead className="table-light">
            <tr>
              <th scope="col">If you cancel</th>
              <th scope="col">Cancellation charge</th>
            </tr>
          </thead>
          <tbody>
            {summary.periods.map((period, idx) => (
              <tr key={idx}>
                <td>
                  {period.when}
                  {period.now && summary.periods.length > 1 && (
                    <Badge bg="secondary" className="ms-2">
                      Now
                    </Badge>
                  )}
                </td>
                <td className={period.free ? "text-success fw-semibold" : "fw-semibold"}>
                  {period.charge}
                  {period.amount && (
                    <span className="text-muted fw-normal"> ({period.amount})</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {summary.note && <small className="text-muted">{summary.note}</small>}
    </div>
  );
};

export default CancellationSummary;
