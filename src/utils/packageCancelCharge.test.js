import { CANCEL_CHARGE_CODE, isCancelChargeRefusal, postWithChargeConfirm } from "./packageCancelCharge";

const refusal = () => ({
  response: { data: { code: CANCEL_CHARGE_CODE, message: "IWTX will charge us about AED 500.00" } },
});

describe("packageCancelCharge", () => {
  let confirmSpy;
  beforeEach(() => {
    confirmSpy = jest.spyOn(window, "confirm");
  });
  afterEach(() => confirmSpy.mockRestore());

  it("knows the refusal by its code only", () => {
    expect(isCancelChargeRefusal(refusal())).toBe(true);
    expect(isCancelChargeRefusal({ response: { data: { message: "x" } } })).toBe(false);
    expect(isCancelChargeRefusal(new Error("network"))).toBe(false);
    expect(isCancelChargeRefusal(undefined)).toBe(false);
  });

  it("asks nothing when there is no charge", async () => {
    const send = jest.fn().mockResolvedValue({ data: "ok" });
    expect(await postWithChargeConfirm(send)).toEqual({ data: "ok" });
    expect(send).toHaveBeenCalledWith({});
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("sends again with the acceptance once it is accepted", async () => {
    confirmSpy.mockReturnValue(true);
    const send = jest.fn().mockRejectedValueOnce(refusal()).mockResolvedValueOnce({ data: "ok" });
    expect(await postWithChargeConfirm(send)).toEqual({ data: "ok" });
    expect(confirmSpy.mock.calls[0][0]).toContain("AED 500.00");
    expect(send).toHaveBeenLastCalledWith({ acceptCancellationCharges: true });
  });

  it("stops when it is not accepted", async () => {
    confirmSpy.mockReturnValue(false);
    const send = jest.fn().mockRejectedValueOnce(refusal());
    expect(await postWithChargeConfirm(send)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("passes any other error on", async () => {
    const error = new Error("network");
    await expect(postWithChargeConfirm(jest.fn().mockRejectedValue(error))).rejects.toBe(error);
  });
});
