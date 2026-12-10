"use client";

import { useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { downloadCsv, formatIsoDate, toCsv } from "@/lib/csv";
import { errorMessage } from "@/lib/errors";
import { Download } from "lucide-react";

const HEADER = ["First name", "Last name", "Email", "Phone", "Address", "City", "State", "ZIP", "Tier", "Role", "Status", "Joined", "Expires", "Renewal emails"];

/** Admin-only member export. Cells are neutralized against spreadsheet formulas in toCsv. */
export function ExportMembersButton() {
  const convex = useConvex();
  const logExport = useMutation(api.memberImport.logExport);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const rows = await convex.query(api.memberImport.exportRows, {});
      if (!rows) throw new Error("Only Admins can export members.");
      const csv = toCsv([
        HEADER,
        ...rows.map((m) => [
          m.firstName, m.lastName, m.email, m.phone, m.address, m.city, m.state, m.zipCode,
          m.tier, m.role, m.status, formatIsoDate(m.joinDate), formatIsoDate(m.renewalDate),
          m.emailOptOut ? "Opted out" : "Yes",
        ]),
      ]);
      downloadCsv(`members-${formatIsoDate(Date.now())}.csv`, csv);
      await logExport({ count: rows.length });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-sm text-destructive">{error}</span>}
      <Button variant="outline" onClick={run} disabled={busy}><Download className="mr-2 h-4 w-4" />{busy ? "Exporting..." : "Export CSV"}</Button>
    </span>
  );
}
