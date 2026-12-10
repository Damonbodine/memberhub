"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useConvex, useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { RoleGuard } from "@/components/role-guard";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ColumnMapper } from "@/components/member-import/column-mapper";
import { guessColumns, parseCsv, type ColumnMap } from "@/lib/csv";
import { buildImportRows, chunk, type ImportRow, type RowProblem } from "@/lib/member-import";
import { errorMessage } from "@/lib/errors";
import { ArrowLeft } from "lucide-react";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;
const LOOKUP_CHUNK = 1000;
const COMMIT_CHUNK = 200;

type DryRun = {
  rows: ImportRow[];
  existing: Set<string>;
  newCount: number;
  existingCount: number;
  problems: RowProblem[];
};

type Result = { created: number; updated: number; skipped: number; errors: RowProblem[] };

export default function MemberImportPage() {
  const convex = useConvex();
  const tiers = useQuery(api.memberImport.tiers);
  const commitBatch = useMutation(api.memberImport.commitBatch);

  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [defaultTierId, setDefaultTierId] = useState<string>("");
  const [mode, setMode] = useState<"skip" | "update">("skip");
  const [dryRun, setDryRun] = useState<DryRun | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo(() => (text.trim() ? parseCsv(text) : []), [text]);
  const header = parsed[0] ?? [];
  const body = parsed.slice(1);
  const activeTiers = (tiers ?? []).filter((t) => t.isActive);
  const tierId = defaultTierId || activeTiers[0]?._id || "";

  const loadText = (value: string) => {
    setText(value);
    setDryRun(null);
    setResult(null);
    setError(null);
    const rows = value.trim() ? parseCsv(value) : [];
    setMap(rows[0] ? guessColumns(rows[0]) : {});
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError("That file is over 5 MB. Split it into smaller files.");
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => loadText(String(reader.result ?? ""));
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsText(file);
  };

  const runDryRun = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (map.email === undefined) throw new Error("Choose which column holds the email address.");
      if (body.length > MAX_ROWS) throw new Error(`Import at most ${MAX_ROWS.toLocaleString()} rows at a time.`);
      const built = buildImportRows(body, map, (tiers ?? []).map((t) => t.name));
      const existing = new Set<string>();
      for (const part of chunk(built.rows.map((r) => r.email), LOOKUP_CHUNK)) {
        for (const e of await convex.query(api.memberImport.existingEmails, { emails: part })) existing.add(e);
      }
      const problems = [...built.problems];
      const rows: ImportRow[] = [];
      for (const r of built.rows) {
        if (!existing.has(r.email) && (!r.firstName || !r.lastName)) {
          problems.push({ rowNumber: r.rowNumber, message: "New member needs a first and last name" });
          continue;
        }
        rows.push(r);
      }
      problems.sort((a, b) => a.rowNumber - b.rowNumber);
      const existingCount = rows.filter((r) => existing.has(r.email)).length;
      setDryRun({ rows, existing, newCount: rows.length - existingCount, existingCount, problems });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!dryRun || !tierId) return;
    const toSend = mode === "skip" ? dryRun.rows.filter((r) => !dryRun.existing.has(r.email)) : dryRun.rows;
    const batches = chunk(toSend, COMMIT_CHUNK);
    const total: Result = { created: 0, updated: 0, skipped: mode === "skip" ? dryRun.existingCount : 0, errors: [] };
    setBusy(true);
    setError(null);
    setProgress({ done: 0, total: toSend.length });
    try {
      for (const batch of batches) {
        const r = await commitBatch({ rows: batch, existing: mode, defaultTierId: tierId as Id<"membershipTiers"> });
        total.created += r.created;
        total.updated += r.updated;
        total.skipped += r.skipped;
        total.errors.push(...r.errors);
        setProgress((p) => (p ? { ...p, done: p.done + batch.length } : p));
      }
      setResult(total);
      setDryRun(null);
    } catch (err) {
      setResult(total);
      setError(`Stopped part way: ${errorMessage(err)} Rows before this batch were saved; running the import again with "skip existing" is safe.`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <RoleGuard allowedRoles={["Admin"]}>
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Link href="/members"><Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button></Link>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Import Members</h1>
            <p className="text-sm text-muted-foreground">Bring in a member list from a spreadsheet. Members are matched by email address. Nobody is emailed by an import.</p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Your file</CardTitle>
            <CardDescription>Save your spreadsheet as CSV and upload it, or copy the cells (with the header row) and paste them below.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <input
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
              onChange={(e) => handleFile(e.target.files?.[0])}
              className="block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5 file:text-sm"
            />
            {fileName && <p className="text-xs text-muted-foreground">Loaded {fileName}</p>}
            <Textarea
              rows={6}
              placeholder={"First name,Last name,Email,Tier,Expires\nJordan,Sample,jordan@example.com,Family,3/3/2027"}
              value={text}
              onChange={(e) => loadText(e.target.value)}
              className="font-mono text-xs"
            />
            {body.length > 0 && <p className="text-sm text-muted-foreground">{body.length.toLocaleString()} row{body.length === 1 ? "" : "s"} found under the header.</p>}
          </CardContent>
        </Card>

        {header.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">2. Match the columns</CardTitle>
              <CardDescription>We guessed from your header row; fix anything that looks wrong. Email is required. Dates like 2027-03-03, 3/3/2027 (month first) and March 3, 2027 all work.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <ColumnMapper header={header} map={map} onChange={(m) => { setMap(m); setDryRun(null); }} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Tier for rows without one</Label>
                  <Select value={tierId} onValueChange={(v) => { setDefaultTierId(v ?? ""); setDryRun(null); }}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Choose a tier">{(v: string) => tiers?.find((t) => t._id === v)?.name ?? "Choose a tier"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {activeTiers.map((t) => <SelectItem key={t._id} value={t._id}>{t.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">When an email already belongs to a member</legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" name="mode" checked={mode === "skip"} onChange={() => setMode("skip")} /> Skip that row (safest)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" name="mode" checked={mode === "update"} onChange={() => setMode("update")} /> Update their name, phone, tier and dates from the file
                  </label>
                </fieldset>
              </div>
              <p className="text-xs text-muted-foreground">New members get the Member role. Their expiry comes from the file, or one year after joining; members whose expiry has passed come in as Expired.</p>
              <Button onClick={runDryRun} disabled={busy || !tierId || body.length === 0}>{busy && !progress ? "Checking..." : "Check file (nothing is saved)"}</Button>
            </CardContent>
          </Card>
        )}

        {dryRun && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">3. Review and import</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-md border p-3"><p className="text-2xl font-semibold">{dryRun.newCount}</p><p className="text-xs text-muted-foreground">new members to create</p></div>
                <div className="rounded-md border p-3"><p className="text-2xl font-semibold">{dryRun.existingCount}</p><p className="text-xs text-muted-foreground">already members ({mode === "skip" ? "will be skipped" : "will be updated"})</p></div>
                <div className="rounded-md border p-3"><p className="text-2xl font-semibold">{dryRun.problems.length}</p><p className="text-xs text-muted-foreground">rows with problems (not imported)</p></div>
              </div>
              {dryRun.problems.length > 0 && (
                <ul className="max-h-60 overflow-y-auto rounded-md border p-3 text-sm space-y-1">
                  {dryRun.problems.slice(0, 500).map((p, i) => <li key={i}>Row {p.rowNumber}: {p.message}</li>)}
                  {dryRun.problems.length > 500 && <li className="text-muted-foreground">and {dryRun.problems.length - 500} more</li>}
                </ul>
              )}
              <Button
                onClick={commit}
                disabled={busy || (dryRun.newCount === 0 && (mode === "skip" || dryRun.existingCount === 0))}
              >
                {progress ? `Importing ${progress.done} of ${progress.total}...` : `Import ${dryRun.newCount + (mode === "update" ? dryRun.existingCount : 0)} rows`}
              </Button>
            </CardContent>
          </Card>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {result && (
          <Card>
            <CardHeader><CardTitle className="text-base">Import finished</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>{result.created} created, {result.updated} updated, {result.skipped} skipped{result.errors.length ? `, ${result.errors.length} rows refused` : ""}.</p>
              {result.errors.length > 0 && (
                <ul className="max-h-60 overflow-y-auto rounded-md border p-3 space-y-1">
                  {result.errors.map((e, i) => <li key={i}>Row {e.rowNumber}: {e.message}</li>)}
                </ul>
              )}
              <Link href="/members" className="text-primary underline">Go to members</Link>
            </CardContent>
          </Card>
        )}
      </div>
    </RoleGuard>
  );
}
