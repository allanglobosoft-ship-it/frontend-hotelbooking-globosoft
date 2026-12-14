// What a room list says when its live rate re-check fails (the "Fetching
// accurate rate…" step before Room Details).
//
// When no answer came back in time, axios's own text ("timeout of 250000ms
// exceeded") or nginx's 504 page means nothing to an agent, so they get
// RATE_CHECK_TIMEOUT_MESSAGE instead. A reply the server did send keeps its
// own message, as before.

export const RATE_CHECK_TIMEOUT_MESSAGE =
  "The live rate took too long to arrive. Please try again in a moment.";

/**
 * True when the re-check got no answer in time: the page's own wait ran out
 * (axios), or nginx's wait for the backend did (504 Gateway Timeout).
 */
export const isRateCheckTimeout = (err) => {
  if (!err) return false;
  if (err.response) return err.response.status === 504;
  if (String(err.code || "") === "ETIMEDOUT") return true;
  return /timeout/i.test(String(err.message || ""));
};

/** The reason to show for a failed re-check, or null when there is none. */
export const rateCheckErrorMessage = (err) => {
  if (isRateCheckTimeout(err)) return RATE_CHECK_TIMEOUT_MESSAGE;
  return (
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    err?.message ||
    null
  );
};
