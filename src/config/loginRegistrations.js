// Account types a visitor can register for from the login page ("Create
// Account As"). Super admin switches each one on or off in Assign Menu →
// Login Page.
//
// Three consumers read this file and must never disagree: pages/Login.jsx
// (the popup), components/LoginRegistrationGuard.jsx (the forms) and
// pages/master/AssignMenu.jsx (the switches). Types and codes must match
// LoginRegistrationType.java on the backend.

/** Role slug Assign Menu uses for the login page. Not a login role. */
export const LOGIN_PAGE_ROLE = "login_page";

/** The Create Account button itself — off hides every option below. */
export const LOGIN_PAGE_GROUP_CODE = "top_login_registration";

export const LOGIN_REGISTRATIONS = [
  { type: "AGENT", label: "Agent", code: "login_reg_agent", icon: "fa-briefcase", path: "/register" },
  { type: "HOTEL", label: "Hotel", code: "login_reg_hotel", icon: "fa-hotel", path: "/hotel-register" },
  { type: "SUPPLIER", label: "Supplier", code: "login_reg_supplier", icon: "fa-truck", path: "/supplier-register" },
  { type: "DMC", label: "DMC", code: "login_reg_dmc", icon: "fa-map-marked-alt", path: "/dmc-register" },
];

/** Every code Assign Menu lists for the login page. */
export const LOGIN_PAGE_CODES = new Set([
  LOGIN_PAGE_GROUP_CODE,
  ...LOGIN_REGISTRATIONS.map((r) => r.code),
]);
