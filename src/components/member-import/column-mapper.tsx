"use client";

import { IMPORT_FIELDS, type ColumnMap, type ImportField } from "@/lib/csv";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NONE = "none";

export function ColumnMapper({
  header,
  map,
  onChange,
}: {
  header: string[];
  map: ColumnMap;
  onChange: (map: ColumnMap) => void;
}) {
  const set = (field: ImportField, value: string | null) => {
    const next: ColumnMap = { ...map };
    if (!value || value === NONE) delete next[field];
    else next[field] = Number(value);
    onChange(next);
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {IMPORT_FIELDS.map((f) => (
        <div key={f.key} className="space-y-1">
          <Label>{f.label}</Label>
          <Select value={map[f.key] === undefined ? NONE : String(map[f.key])} onValueChange={(v) => set(f.key, v)}>
            <SelectTrigger className="w-full">
              <SelectValue>
                {(v: string) => (v === NONE || v === undefined ? "Not in file" : header[Number(v)]?.trim() || `Column ${Number(v) + 1}`)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not in file</SelectItem>
              {header.map((h, i) => (
                <SelectItem key={i} value={String(i)}>{h.trim() || `Column ${i + 1}`}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
    </div>
  );
}
