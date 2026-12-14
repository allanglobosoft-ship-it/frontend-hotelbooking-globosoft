import {
  RATE_CHECK_TIMEOUT_MESSAGE,
  isRateCheckTimeout,
  rateCheckErrorMessage,
} from "./rateCheckErrors";

describe("rate re-check error messages", () => {
  it("turns the page's own timeout into a plain message", () => {
    const err = { code: "ECONNABORTED", message: "timeout of 250000ms exceeded" };
    expect(isRateCheckTimeout(err)).toBe(true);
    expect(rateCheckErrorMessage(err)).toBe(RATE_CHECK_TIMEOUT_MESSAGE);
  });

  it("treats nginx's 504 as a timeout, not its HTML page", () => {
    const err = {
      message: "Request failed with status code 504",
      response: { status: 504, data: "<html>504 Gateway Time-out</html>" },
    };
    expect(rateCheckErrorMessage(err)).toBe(RATE_CHECK_TIMEOUT_MESSAGE);
  });

  it("keeps the server's own message when it replied", () => {
    const err = {
      message: "Request failed with status code 500",
      response: { status: 500, data: { message: "Rate no longer available" } },
    };
    expect(isRateCheckTimeout(err)).toBe(false);
    expect(rateCheckErrorMessage(err)).toBe("Rate no longer available");
  });

  it("does not call an aborted request a timeout", () => {
    const err = { code: "ECONNABORTED", message: "Request aborted" };
    expect(isRateCheckTimeout(err)).toBe(false);
    expect(rateCheckErrorMessage(err)).toBe("Request aborted");
  });

  it("returns null when there is nothing to show", () => {
    expect(rateCheckErrorMessage(null)).toBeNull();
    expect(rateCheckErrorMessage({})).toBeNull();
  });
});
