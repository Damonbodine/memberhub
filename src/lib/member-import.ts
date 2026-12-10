// Turn parsed CSV rows into import rows for convex/memberImport.commitBatch,
// with per-row problems for the dry run. Pure, so it can be tested alone.

import { type ColumnMap, parseDate, splitName } from "./csv";

export type ImportRow = {
  rowNumber: number;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  tierName?: string;
  joinDate?: number;
  renewalDate?: number;
};

export type RowProblem = { rowNumber: number; message: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeImportEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Build import rows. `rowNumber` is the spreadsheet row (header is row 1).
 * Rows with a bad email or date are reported, not sent. Later rows with an
 * email already seen in the file are reported as duplicates.
 */
export function buildImportRows(
  data: string[][],
  map: ColumnMap,
  knownTierNames: string[]
): { rows: ImportRow[]; problems: RowProblem[]; duplicates: number; blank: number } {
  const rows: ImportRow[] = [];
  const problems: RowProblem[] = [];
  const seen = new Set<string>();
  const tiers = new Set(knownTierNames.map((t) => t.toLowerCase()));
  let duplicates = 0;
  let blank = 0;
  const cell = (r: string[], i: number | undefined) => (i === undefined ? "" : (r[i] ?? "").trim());

  data.forEach((r, idx) => {
    const rowNumber = idx + 2;
    if (r.every((c) => !c.trim())) {
      blank++;
      return;
    }
    const email = normalizeImportEmail(cell(r, map.email));
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      problems.push({ rowNumber, message: email ? `Invalid email "${email.slice(0, 60)}"` : "Missing email" });
      return;
    }
    if (seen.has(email)) {
      duplicates++;
      problems.push({ rowNumber, message: `Duplicate of an earlier row (${email})` });
      return;
    }
    seen.add(email);

    let firstName = cell(r, map.firstName);
    let lastName = cell(r, map.lastName);
    if ((!firstName || !lastName) && map.fullName !== undefined) {
      const split = splitName(cell(r, map.fullName));
      firstName ||= split.firstName;
      lastName ||= split.lastName;
    }

    const tierName = cell(r, map.tier);
    if (tierName && !tiers.has(tierName.toLowerCase())) {
      problems.push({ rowNumber, message: `Unknown tier "${tierName.slice(0, 40)}"` });
      return;
    }

    const joinRaw = cell(r, map.joinDate);
    const renewalRaw = cell(r, map.renewalDate);
    const joinDate = joinRaw ? parseDate(joinRaw) : null;
    const renewalDate = renewalRaw ? parseDate(renewalRaw) : null;
    if (joinRaw && joinDate === null) {
      problems.push({ rowNumber, message: `Can't read join date "${joinRaw.slice(0, 30)}"` });
      return;
    }
    if (renewalRaw && renewalDate === null) {
      problems.push({ rowNumber, message: `Can't read expiry date "${renewalRaw.slice(0, 30)}"` });
      return;
    }

    const row: ImportRow = { rowNumber, firstName: firstName.slice(0, 80), lastName: lastName.slice(0, 80), email };
    const phone = cell(r, map.phone);
    if (phone) row.phone = phone.slice(0, 30);
    if (tierName) row.tierName = tierName;
    if (joinDate !== null) row.joinDate = joinDate;
    if (renewalDate !== null) row.renewalDate = renewalDate;
    rows.push(row);
  });

  return { rows, problems, duplicates, blank };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
