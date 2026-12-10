"use client";

import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import {
  applyMergeFields,
  BODY_MAX,
  MERGE_FIELDS,
  SAMPLE_MERGE_VALUES,
  SUBJECT_MAX,
  unknownMergeFields,
} from "@convex/lib/templates";
import type { RenewalStage } from "@convex/lib/renewalStages";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { errorMessage } from "@/lib/errors";

export type TemplateRow = {
  stage: RenewalStage;
  label: string;
  subject: string;
  body: string;
  enabled: boolean;
  customized: boolean;
  updatedAt: number | null;
};

export function TemplateEditor({ template }: { template: TemplateRow }) {
  const save = useMutation(api.renewalEmails.saveTemplate);
  const reset = useMutation(api.renewalEmails.resetTemplate);
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.body);
  const [enabled, setEnabled] = useState(template.enabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  // Pick up the saved version after a save or reset.
  useEffect(() => {
    setSubject(template.subject);
    setBody(template.body);
    setEnabled(template.enabled);
  }, [template.subject, template.body, template.enabled]);

  const dirty = subject !== template.subject || body !== template.body || enabled !== template.enabled;
  const unknown = unknownMergeFields(subject + "\n" + body);

  const handleSave = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await save({ stage: template.stage, subject, body, enabled });
      setMessage({ tone: "ok", text: "Saved." });
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err, "Could not save the template.") });
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm("Replace this email with the default wording?")) return;
    setBusy(true);
    setMessage(null);
    try {
      await reset({ stage: template.stage });
      setMessage({ tone: "ok", text: "Reset to the default wording." });
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err, "Could not reset the template.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">{template.label}</CardTitle>
          {!template.enabled && <Badge variant="outline">Off</Badge>}
          {template.customized ? <Badge variant="outline">Edited</Badge> : <Badge variant="outline">Default wording</Badge>}
        </div>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <label className="flex items-center gap-3 text-sm">
            <Checkbox checked={enabled} onCheckedChange={(c) => setEnabled(c === true)} />
            Send this email
          </label>
          <div className="space-y-2">
            <Label htmlFor={`subject-${template.stage}`}>Subject</Label>
            <Input id={`subject-${template.stage}`} maxLength={SUBJECT_MAX} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`body-${template.stage}`}>Message</Label>
            <Textarea id={`body-${template.stage}`} rows={12} maxLength={BODY_MAX} value={body} onChange={(e) => setBody(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              Merge fields: {MERGE_FIELDS.map((f) => `{{${f.key}}}`).join(" ")}. Blank lines start a new paragraph.
            </p>
          </div>
          {unknown.length > 0 && (
            <p className="text-sm text-destructive">Unknown merge field: {unknown.map((f) => `{{${f}}}`).join(", ")}</p>
          )}
          {message && (
            <p className={message.tone === "error" ? "text-sm text-destructive" : "text-sm text-green-600"}>{message.text}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={handleSave} disabled={busy || !dirty || unknown.length > 0}>{busy ? "Saving..." : "Save"}</Button>
            {dirty && (
              <Button variant="outline" disabled={busy} onClick={() => { setSubject(template.subject); setBody(template.body); setEnabled(template.enabled); }}>
                Discard changes
              </Button>
            )}
            {template.customized && <Button variant="ghost" disabled={busy} onClick={handleReset}>Reset to default</Button>}
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Preview with sample data</p>
          <div className="rounded-md border bg-muted/30 p-4 text-sm">
            <p className="font-medium">{applyMergeFields(subject, SAMPLE_MERGE_VALUES)}</p>
            <div className="mt-3 whitespace-pre-wrap text-muted-foreground">{applyMergeFields(body, SAMPLE_MERGE_VALUES)}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
