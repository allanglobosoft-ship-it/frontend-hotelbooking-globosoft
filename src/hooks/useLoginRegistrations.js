import { useEffect, useState } from "react";
import axios from "axios";
import { LOGIN_REGISTRATIONS } from "../config/loginRegistrations";

const ALL_TYPES = new Set(LOGIN_REGISTRATIONS.map((r) => r.type));

/**
 * Registrations super admin has left open in Assign Menu → Login Page, from
 * GET /api/config/login-registrations.
 *
 * Plain axios instead of axiosInstance on purpose: this runs on the login
 * page, where the shared client would answer a 401/403 (a backend without
 * this endpoint yet, or an old token still in the tab) with the "Session
 * Expired" popup.
 *
 * @return {{ openTypes: Set<string>, loading: boolean }} Fail-open: every
 *         type on any error, because the backend refuses a closed
 *         registration anyway.
 */
export default function useLoginRegistrations() {
  const [state, setState] = useState({ openTypes: ALL_TYPES, loading: true });

  useEffect(() => {
    let cancelled = false;
    axios
      .get("/api/config/login-registrations", {
        baseURL: process.env.REACT_APP_API_BASE_URL,
        timeout: 10000,
      })
      .then((res) => {
        if (cancelled) return;
        const types = res?.data?.types;
        setState({
          openTypes: Array.isArray(types) ? new Set(types) : ALL_TYPES,
          loading: false,
        });
      })
      .catch(() => {
        if (!cancelled) setState({ openTypes: ALL_TYPES, loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
