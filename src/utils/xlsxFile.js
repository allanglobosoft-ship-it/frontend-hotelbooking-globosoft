// Builds and downloads a one-sheet .xlsx file in the browser, with no library:
// an .xlsx is a ZIP of a few XML parts, and the parts are stored uncompressed.
//
// A real workbook (rather than the CSV the report pages download) keeps what
// Excel would otherwise change when it opens a CSV: long confirmation numbers
// stay text instead of turning into 1.23E+15, and dates stay dates whatever
// the computer's date order. Text cells are stored as text, so a value that
// starts with = + - @ can never run as a formula.

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_NS = "http://schemas.openxmlformats.org/package/2006";
const MAX_CELL_LENGTH = 32767; // Excel's own limit per cell

// Positions in the cellXfs list of STYLES_XML.
const STYLE = { header: 1, text: 2, number: 3, date: 4, isoDate: 5 };

// The \ before / and - keeps the separator as written; Excel would otherwise
// swap in the computer's own (05/11/2026 shown as 05-11-2026).
const STYLES_XML =
  `${XML_HEAD}<styleSheet xmlns="${MAIN_NS}">` +
  '<numFmts count="2">' +
  '<numFmt numFmtId="164" formatCode="dd\\/mm\\/yyyy"/>' +
  '<numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/>' +
  "</numFmts>" +
  '<fonts count="2">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
  "</fonts>" +
  '<fills count="3">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill>' +
  "</fills>" +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="6">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
  "</cellXfs>" +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

const escapeXml = (value) =>
  String(value)
    .slice(0, MAX_CELL_LENGTH)
    // Characters XML does not allow at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    // Excel reads "_x0041_" as an escaped character; keep it as typed.
    .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 0 → "A", 25 → "Z", 26 → "AA". */
const columnName = (index) => {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
};

/** Excel's day number for a "yyyy-MM-dd…" value, or null when it is not one. */
const excelDay = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return null;
  // 25569 = 1970-01-01. Excel has no usable dates before March 1900.
  const serial = utc.getTime() / 86400000 + 25569;
  return serial > 60 ? serial : null;
};

const textCell = (ref, value, style) =>
  `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;

const cellXml = (ref, value, type) => {
  if (value === null || value === undefined || value === "") return "";
  if (type === "number" && Number.isFinite(Number(value))) {
    return `<c r="${ref}" s="${STYLE.number}"><v>${Number(value)}</v></c>`;
  }
  if (type === "date" || type === "isoDate") {
    const serial = excelDay(value);
    if (serial !== null) {
      return `<c r="${ref}" s="${STYLE[type]}"><v>${serial}</v></c>`;
    }
  }
  return textCell(ref, value, STYLE.text);
};

const sheetXml = (columns, rows) => {
  const cols = columns
    .map((col, i) => `<col min="${i + 1}" max="${i + 1}" width="${col.width || 16}" customWidth="1"/>`)
    .join("");
  const header = columns
    .map((col, i) => textCell(`${columnName(i)}1`, col.header, STYLE.header))
    .join("");
  const body = rows
    .map((row, r) => {
      const rowNumber = r + 2;
      const cells = columns
        .map((col, c) => cellXml(`${columnName(c)}${rowNumber}`, row[c], col.type))
        .join("");
      return `<row r="${rowNumber}">${cells}</row>`;
    })
    .join("");
  return (
    `${XML_HEAD}<worksheet xmlns="${MAIN_NS}">` +
    // Header row stays visible while scrolling.
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${cols}</cols>` +
    `<sheetData><row r="1">${header}</row>${body}</sheetData>` +
    "</worksheet>"
  );
};

/** Excel sheet names: at most 31 characters, none of [ ] : * ? / \ */
const safeSheetName = (name) =>
  String(name || "").replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet1";

const workbookParts = (sheetName, columns, rows) => [
  [
    "[Content_Types].xml",
    `${XML_HEAD}<Types xmlns="${PACKAGE_NS}/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      "</Types>",
  ],
  [
    "_rels/.rels",
    `${XML_HEAD}<Relationships xmlns="${PACKAGE_NS}/relationships">` +
      `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>` +
      "</Relationships>",
  ],
  [
    "xl/workbook.xml",
    `${XML_HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets>` +
      `<sheet name="${escapeXml(safeSheetName(sheetName))}" sheetId="1" r:id="rId1"/>` +
      "</sheets></workbook>",
  ],
  [
    "xl/_rels/workbook.xml.rels",
    `${XML_HEAD}<Relationships xmlns="${PACKAGE_NS}/relationships">` +
      `<Relationship Id="rId1" Type="${REL_NS}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${REL_NS}/styles" Target="styles.xml"/>` +
      "</Relationships>",
  ],
  ["xl/styles.xml", STYLES_XML],
  ["xl/worksheets/sheet1.xml", sheetXml(columns, rows)],
];

// ── ZIP (stored, no compression) ────────────────────────────────────────

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

const crc32 = (bytes) => {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

/** Little-endian bytes for a list of [value, byteCount] fields. */
const record = (fields) => {
  const bytes = new Uint8Array(fields.reduce((sum, [, size]) => sum + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  fields.forEach(([value, size]) => {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  });
  return bytes;
};

const zipParts = (files) => {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  const local = [];
  const central = [];
  let offset = 0;
  let centralSize = 0;

  files.forEach(([path, content]) => {
    const name = encoder.encode(path);
    const data = encoder.encode(content);
    // Fields the local header and the central directory entry share.
    const common = [
      [20, 2], // version needed
      [0x0800, 2], // UTF-8 names
      [0, 2], // stored
      [dosTime, 2],
      [dosDate, 2],
      [crc32(data), 4],
      [data.length, 4],
      [data.length, 4],
      [name.length, 2],
      [0, 2], // extra field length
    ];
    const localHeader = record([[0x04034b50, 4], ...common]);
    const centralHeader = record([
      [0x02014b50, 4],
      [20, 2], // version made by
      ...common,
      [0, 2], // comment length
      [0, 2], // disk number
      [0, 2], // internal attributes
      [0, 4], // external attributes
      [offset, 4],
    ]);
    local.push(localHeader, name, data);
    central.push(centralHeader, name);
    offset += localHeader.length + name.length + data.length;
    centralSize += centralHeader.length + name.length;
  });

  const end = record([
    [0x06054b50, 4],
    [0, 2],
    [0, 2],
    [files.length, 2],
    [files.length, 2],
    [centralSize, 4],
    [offset, 4],
    [0, 2],
  ]);
  return [...local, ...central, end];
};

/**
 * The workbook as a Blob.
 * columns: [{ header, width, type }] — type "text" (default), "number",
 *   "date" (shown dd/mm/yyyy) or "isoDate" (shown yyyy-mm-dd). Date values are
 *   "yyyy-MM-dd…" strings; anything else in such a column is written as text.
 * rows: one array of cell values per row, in column order. Empty values leave
 *   the cell blank.
 */
export function buildXlsx({ sheetName, columns, rows }) {
  return new Blob(zipParts(workbookParts(sheetName, columns, rows)), { type: XLSX_MIME });
}

/** Builds the workbook and hands it to the browser as a download. */
export function downloadXlsx({ fileName, ...workbook }) {
  const url = URL.createObjectURL(buildXlsx(workbook));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
