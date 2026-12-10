// CSV helpers for the member import and export. No dependencies, so the
// stand-alone test script can bundle this file too.

/** Parse CSV (or tab/semicolon separated) text into rows of cells. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const delimiter = pickDelimiter(firstLine);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function pickDelimiter(line: string): string {
  const counts: [string, number][] = [",", "\t", ";"].map((d) => [d, line.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

/**
 * Stop spreadsheet apps from running a cell as a formula: anything starting
 * with = + - @ tab or carriage return gets a leading apostrophe.
 */
export function neutralizeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function quoteCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  return rows
    .map((r) => r.map((c) => quoteCell(neutralizeCell(c === null || c === undefined ? "" : String(c)))).join(","))
    .join("\r\n") + "\r\n";
}

export function downloadCsv(filename: string, csv: string) {
  // The BOM makes Excel read UTF-8 names correctly.
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ─── Column guessing ───────────────────────────────────────────────────────

export type ImportField = "firstName" | "lastName" | "fullName" | "email" | "phone" | "tier" | "joinDate" | "renewalDate";

export const IMPORT_FIELDS: { key: ImportField; label: string }[] = [
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "fullName", label: "Full name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "tier", label: "Tier" },
  { key: "joinDate", label: "Join date" },
  { key: "renewalDate", label: "Expiry date" },
];

const PATTERNS: [ImportField, RegExp][] = [
  ["email", /^(e-?mail|email ?address|e-?mail address)$|e-?mail/],
  ["firstName", /^(first|first ?name|given ?name|fname|forename)$/],
  ["lastName", /^(last|last ?name|surname|family ?name|lname)$/],
  ["fullName", /^(name|full ?name|member ?name|member)$/],
  ["phone", /phone|mobile|cell|tel/],
  ["tier", /tier|level|membership ?type|type|plan|category/],
  ["renewalDate", /expir|renewal|renews|due|valid ?until|end ?date|paid ?through|through/],
  ["joinDate", /join|start|since|member ?since|signed ?up|created/],
];

export type ColumnMap = Partial<Record<ImportField, number>>;

export function guessColumns(header: string[]): ColumnMap {
  const map: ColumnMap = {};
  const used = new Set<number>();
  for (const [field, re] of PATTERNS) {
    for (let i = 0; i < header.length; i++) {
      if (used.has(i)) continue;
      const h = header[i].trim().toLowerCase().replace(/[_.]+/g, " ").replace(/\s+/g, " ");
      if (re.test(h)) {
        map[field] = i;
        used.add(i);
        break;
      }
    }
  }
  return map;
}

/** "Sample, Jordan" or "Jordan Q. Sample" into first and last. */
export function splitName(full: string): { firstName: string; lastName: string } {
  const name = full.trim().replace(/\s+/g, " ");
  if (name.includes(",")) {
    const [last, first] = name.split(",", 2).map((s) => s.trim());
    return { firstName: first ?? "", lastName: last ?? "" };
  }
  const parts = name.split(" ");
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Read a date the way spreadsheets export it. Returns noon UTC on that day
 * (so it shows as the same calendar day in any US time zone), or null.
 * Slash dates are read as month/day/year.
 */
export function parseDate(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    [m, d, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (y < 100) y += y < 70 ? 2000 : 1900;
  } else if ((match = s.match(/^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i))) {
    m = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1;
    [d, y] = [Number(match[2]), Number(match[3])];
  } else if ((match = s.match(/^(\d{1,2}) ([a-z]{3,9})\.?,? (\d{4})$/i))) {
    m = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
    [d, y] = [Number(match[1]), Number(match[3])];
  } else {
    return null;
  }
  if (!m || m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const ms = Date.UTC(y, m - 1, d, 12);
  // Reject 2/31 and the like.
  if (new Date(ms).getUTCDate() !== d) return null;
  return ms;
}

export function formatIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
