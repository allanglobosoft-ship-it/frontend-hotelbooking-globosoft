import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { MemoryRouter } from "react-router-dom";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

import axiosInstance from "../components/AxiosInstance";
import Invoice from "./Invoice";

jest.mock("../components/AxiosInstance", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));
jest.mock("../components/Sidebar", () => ({ __esModule: true, default: () => null }));
jest.mock("../components/TopBar", () => ({ __esModule: true, default: () => null }));
jest.mock("react-hot-toast", () => {
  const toast = { error: jest.fn(), success: jest.fn() };
  return { __esModule: true, toast, default: toast };
});
// jsPDF needs TextEncoder, which jsdom lacks: a stand-in document (set up in
// beforeEach, since CRA resets mock implementations before every test)
// records the calls.
jest.mock("jspdf", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("jspdf-autotable", () => ({ __esModule: true, default: jest.fn() }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const makeDoc = () => ({
  setProperties: jest.fn(),
  setFont: jest.fn(),
  setFontSize: jest.fn(),
  setTextColor: jest.fn(),
  text: jest.fn(),
  getNumberOfPages: jest.fn(() => 1),
  setPage: jest.fn(),
  autoPrint: jest.fn(),
  output: jest.fn(() => "pdf-bytes"),
  internal: { pageSize: { getWidth: () => 297, getHeight: () => 210 } },
});

// The grid shows a handful of rows per page; the list holds 501 invoices,
// one more than an export page (500), so Print has to fetch two pages.
const ALL = Array.from({ length: 501 }, (_, i) => ({
  bookingId: i + 1,
  bookingType: "Hotel",
  bookingCode: `BK${i + 1}`,
  customerName: `Guest ${i + 1}`,
  agentName: "Agent",
}));

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));
const printButton = () =>
  Array.from(document.body.querySelectorAll("button")).find((b) =>
    b.textContent.trim().startsWith("Print"),
  );

describe("Tax Invoice List — Print", () => {
  let container;
  let root;

  beforeEach(async () => {
    jsPDF.mockImplementation(makeDoc);
    // jsdom has no blob URLs.
    URL.createObjectURL = jest.fn(() => "blob:tax-invoice-list");
    URL.revokeObjectURL = jest.fn();
    axiosInstance.get.mockImplementation((url, config) => {
      // Export call: "/api/unified-bookings/list" with { params: { page, size } }.
      if (url === "/api/unified-bookings/list") {
        const { page, size } = config.params;
        const content = ALL.slice(page * size, (page + 1) * size);
        return Promise.resolve({
          data: { content, totalElements: ALL.length, totalPages: Math.ceil(ALL.length / size) },
        });
      }
      // Grid call: "/api/unified-bookings/list?page=0&size=N".
      if (url.startsWith("/api/unified-bookings/list")) {
        const size = Number(new URLSearchParams(url.split("?")[1]).get("size"));
        return Promise.resolve({
          data: { content: ALL.slice(0, size), totalElements: ALL.length, totalPages: Math.ceil(ALL.length / size) },
        });
      }
      return Promise.resolve({ data: [] });
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Invoice />
        </MemoryRouter>
      )
    );
    await flush();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  it("puts every invoice of the list into the PDF, not only the rows on screen", async () => {
    await act(async () => printButton().click());
    await flush();

    expect(axiosInstance.get).toHaveBeenCalledWith(
      "/api/unified-bookings/list",
      expect.objectContaining({ params: { page: 0, size: 500 } }),
    );
    expect(axiosInstance.get).toHaveBeenCalledWith(
      "/api/unified-bookings/list",
      expect.objectContaining({ params: { page: 1, size: 500 } }),
    );

    expect(autoTable).toHaveBeenCalledTimes(1);
    const { body } = autoTable.mock.calls[0][1];
    expect(body).toHaveLength(501);
    expect(body[0].slice(0, 4)).toEqual(["1", "Guest 1", "Agent", "BK1"]);
    expect(body[500].slice(0, 4)).toEqual(["501", "Guest 501", "Agent", "BK501"]);
  });

  it("opens the PDF in the viewer with the print dialog requested", async () => {
    await act(async () => printButton().click());
    await flush();

    const doc = jsPDF.mock.results[0].value;
    expect(doc.autoPrint).toHaveBeenCalled();
    expect(document.body.querySelector(".modal-title").textContent).toBe("Tax Invoice List");
    expect(document.body.querySelector('iframe[title="Tax Invoice List"]').getAttribute("src")).toBe(
      "blob:tax-invoice-list",
    );
  });
});
