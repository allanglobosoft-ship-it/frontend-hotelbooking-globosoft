import React from "react";
import { useNavigate } from "react-router-dom";
import { Button, Container, Spinner } from "react-bootstrap";
import useLoginRegistrations from "../hooks/useLoginRegistrations";
import { LOGIN_REGISTRATIONS } from "../config/loginRegistrations";

/**
 * Wraps a public registration form so that a type switched off in Assign Menu
 * → Login Page cannot be opened by its URL either. The backend refuses the
 * submit as well; this only saves the visitor from filling in the form.
 *
 * Styled by Register.css / RegisterModern.css, which the wrapped forms load.
 */
const LoginRegistrationGuard = ({ type, children }) => {
  const navigate = useNavigate();
  const { openTypes, loading } = useLoginRegistrations();

  if (loading) {
    return (
      <div className="min-vh-100 d-flex align-items-center justify-content-center">
        <Spinner animation="border" variant="primary" />
      </div>
    );
  }

  if (openTypes.has(type)) return children;

  const label = LOGIN_REGISTRATIONS.find((r) => r.type === type)?.label || "This";
  return (
    <div className="register-page">
      <Container fluid className="px-0">
        <div className="register-container">
          {/* Same header as the forms themselves. */}
          <div className="register-header">
            <div className="header-content">
              <div className="header-left">
                <h1 className="register-title">{label} registration is not available</h1>
                <p className="register-subtitle">
                  It is switched off at the moment. Please contact us for assistance.
                </p>
              </div>
              <div className="header-right">
                <img
                  className="register-logo"
                  src={`${process.env.PUBLIC_URL}/images/logo-1.jpg`}
                  alt="Logo"
                />
              </div>
            </div>
            <div className="back-to-login">
              <Button
                variant="outline-secondary"
                size="sm"
                onClick={() => navigate("/")}
                className="back-button"
              >
                Back to Home
              </Button>
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
};

export default LoginRegistrationGuard;
