import Swal from "sweetalert2";

/**
 * What a Supplier login may do on the New Booking pages: search and walk
 * through a booking up to its last step, without picking an agent, but never
 * make or confirm the booking. The backend enforces the same rule
 * (partner/security/SupplierBookingBlock), so these helpers only decide what
 * the screen shows.
 */

/**
 * True for a Supplier login. Same active-role rule as PrivateRoute: the role
 * in use, else the first role of the login. DMC logins are not included.
 */
export function isSupplierLogin() {
  try {
    const active = (sessionStorage.getItem("currentActiveRole") || "")
      .trim()
      .toLowerCase();
    const first = (sessionStorage.getItem("userRole") || "")
      .split(",")[0]
      .trim()
      .toLowerCase();
    return (active || first) === "supplier";
  } catch {
    return false;
  }
}

/**
 * The Build Your Own Package cart calls need an id in the request, but the
 * server keeps a Supplier's cart under its own login whatever the id says
 * (PackageCartOwner), so this one only marks "no agent".
 */
export const SUPPLIER_CART_ID = "0";

export const SUPPLIER_BOOKING_DENIED_TITLE = "Booking Not Permitted";
export const SUPPLIER_BOOKING_DENIED_MESSAGE =
  "You are not permitted to do the booking with a Supplier login.";

export function showSupplierBookingDenied() {
  return Swal.fire({
    title: SUPPLIER_BOOKING_DENIED_TITLE,
    text: SUPPLIER_BOOKING_DENIED_MESSAGE,
    icon: "error",
    confirmButtonText: "OK",
  });
}

/**
 * First line of every handler that makes, pays for or confirms a booking:
 * for a Supplier login it shows the error modal and returns true, so nothing
 * is sent. Every other login gets false and continues as before.
 */
export function blockSupplierBooking() {
  if (!isSupplierLogin()) return false;
  showSupplierBookingDenied();
  return true;
}
