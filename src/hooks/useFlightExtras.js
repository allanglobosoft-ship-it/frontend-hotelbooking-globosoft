import { useCallback, useEffect, useMemo, useState } from "react";
import axiosInstance from "../components/AxiosInstance";
import {
  addOnLines,
  addOnsPayload,
  copyToAllFlights,
  departureDate,
  extraField,
  extrasErrors,
  extrasPayload,
  hasChoices,
  sumAmounts,
  tripFlights,
  withChoice,
} from "../utils/flightExtras";

/**
 * The extras of a booking in progress. Nothing is chosen until the agent
 * chooses it, and add-on prices always come from the last loaded catalogue.
 */
const useFlightExtras = (rec) => {
  const flights = useMemo(() => tripFlights(rec), [rec]);
  const departure = useMemo(() => departureDate(rec), [rec]);

  const [catalogue, setCatalogue] = useState(null); // { services, addOns }
  const [loadFailed, setLoadFailed] = useState(false);
  const [choices, setChoices] = useState({});
  const [quantities, setQuantities] = useState({});
  const [errors, setErrors] = useState({});

  const reload = useCallback(async () => {
    if (!departure) return;
    try {
      const res = await axiosInstance.get("/api/amadeus/flight-extras/catalog", {
        params: { departure },
      });
      setCatalogue(res.data);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [departure]);

  useEffect(() => {
    reload();
  }, [reload]);

  const lines = useMemo(
    () => addOnLines(catalogue?.addOns, quantities),
    [catalogue, quantities],
  );

  const clearErrors = (passenger, flight) =>
    setErrors((prev) => {
      const prefix = extraField(passenger, flight, "");
      return Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(prefix)));
    });

  return {
    flights,
    catalogue,
    loadFailed,
    reload,
    choices,
    errors,
    quantities,
    addOnLines: lines,
    addOnTotal: sumAmounts(...lines.map((l) => l.amount)),
    wanted: hasChoices(choices) || lines.length > 0,
    setChoice: (passenger, flight, key, value) => {
      setChoices((prev) => withChoice(prev, passenger, flight, key, value));
      clearErrors(passenger, flight);
    },
    copyToAll: (passenger) =>
      setChoices((prev) => copyToAllFlights(prev, passenger, flights.length)),
    setQuantity: (addonId, quantity) =>
      setQuantities((prev) => ({ ...prev, [addonId]: quantity })),
    validate: () => {
      const found = extrasErrors(choices, catalogue?.services);
      setErrors(found);
      return found;
    },
    payload: () => ({
      extras: extrasPayload(choices, flights, catalogue?.services),
      addOns: addOnsPayload(lines),
    }),
  };
};

export default useFlightExtras;
