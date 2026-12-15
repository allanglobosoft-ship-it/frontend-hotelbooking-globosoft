import axiosInstance from "../components/AxiosInstance";

/**
 * Country master as react-select options: { value: id, label: name, code:
 * 2-letter country code }. The first 50 rows when nothing is typed, a name
 * search otherwise.
 */
export const fetchCountryOptions = async (search = "") => {
  const response = await axiosInstance.get(
    search ? `/api/country?search=${encodeURIComponent(search)}` : "/api/country?limit=50"
  );
  return Array.isArray(response.data)
    ? response.data.map((country) => ({
        value: country.id,
        label: country.name,
        code: country.countryCode,
      }))
    : [];
};
