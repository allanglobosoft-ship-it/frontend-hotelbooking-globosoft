/**
 * A package whose hotel was booked with a supplier can cost a cancellation
 * charge. The backend then refuses to cancel or reject the package with this
 * code until a member of staff accepts the charge. An agent login gets a plain
 * refusal without the code: agents can't accept it.
 */
export const CANCEL_CHARGE_CODE = "CANCELLATION_CHARGES_NOT_ACKNOWLEDGED";

export const isCancelChargeRefusal = (error) =>
  error?.response?.data?.code === CANCEL_CHARGE_CODE;

/**
 * Sends a request that cancels a package. When the hotel would be charged for,
 * shows the charge and asks; accepted = sent again with the acceptance.
 *
 * @param send function taking the extra body fields and returning the request
 * @returns the response, or null when the charge was not accepted
 */
export const postWithChargeConfirm = async (send) => {
  try {
    return await send({});
  } catch (error) {
    if (!isCancelChargeRefusal(error)) throw error;
    const accepted = window.confirm(
      `${error.response.data.message}\n\nDo you accept this charge and want to continue?`,
    );
    return accepted ? send({ acceptCancellationCharges: true }) : null;
  }
};
