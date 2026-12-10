"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { formatLongDate } from "@convex/lib/templates";
import { RENEWAL_STAGES, STAGE_WINDOWS } from "@convex/lib/renewalStages";
import { RoleGuard } from "@/components/role-guard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { SequenceStatus } from "@/components/renewal-emails/sequence-status";
import { TemplateEditor } from "@/components/renewal-emails/template-editor";

const OUTCOME_LABEL: Record<string, string> = {
  send: "Will be emailed",
  alreadySent: "Already sent this term",
  stageOff: "This email is turned off",
  optedOut: "Opted out of renewal emails",
  renewalPending: "Renewal waiting on payment",
  noEmail: "No valid email address",
  status: "Not an active member (applicant or suspended)",
  lifetime: "Lifetime member",
};

function daysText(days: number) {
  if (days === 0) return "Today";
  if (days > 0) return `In ${days} day${days === 1 ? "" : "s"}`;
  return `${-days} day${days === -1 ? "" : "s"} ago`;
}

function Spinner() {
  return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>;
}

export default function RenewalEmailsPage() {
  const preview = useQuery(api.renewalEmails.preview);
  const templates = useQuery(api.renewalEmails.listTemplates);
  const recent = useQuery(api.renewalEmails.recentSends);
  const currentUser = useQuery(api.members.getCurrentUser);

  return (
    <RoleGuard allowedRoles={["Admin", "StaffMember"]}>
      {preview === undefined || templates === undefined ? (
        <Spinner />
      ) : preview === null || templates === null ? (
        <p className="text-sm text-muted-foreground">Only staff can see renewal emails.</p>
      ) : (
        <div className="space-y-6">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Renewal Emails</h1>
            <p className="text-sm text-muted-foreground">
              Five reminder emails per membership term, each with the member&apos;s own renewal link. In-app notices on
              the Notifications page still run as before.
            </p>
          </div>

          <SequenceStatus
            enabled={preview.enabled}
            emailHold={preview.emailHold}
            providerConfigured={preview.providerConfigured}
            isAdmin={currentUser?.role === "Admin"}
          />

          <Card>
            <CardHeader>
              <CardTitle>Who would get emailed today</CardTitle>
              <CardDescription>
                {preview.wouldSend} member{preview.wouldSend === 1 ? "" : "s"} would get an email if the daily run happened now
                {preview.enabled ? "." : " (the sequence is off, so nobody will)."} Nothing is sent from this page.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-5">
                {RENEWAL_STAGES.map((stage) => (
                  <div key={stage} className="rounded-md border p-3">
                    <p className="text-2xl font-semibold">{preview.counts[stage]}</p>
                    <p className="text-xs text-muted-foreground">{STAGE_WINDOWS[stage].label}</p>
                  </div>
                ))}
              </div>
              {Object.keys(preview.skipped).length > 0 && (
                <p className="text-sm text-muted-foreground">
                  Skipped: {Object.entries(preview.skipped).map(([reason, n]) => `${n} ${(OUTCOME_LABEL[reason] ?? reason).toLowerCase()}`).join("; ")}.
                </p>
              )}
              {preview.truncated && (
                <p className="text-sm text-amber-600">Only the first 2,000 members near their renewal date are counted here; the daily run covers everyone.</p>
              )}
              {preview.rows.length > 0 && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Tier</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Today</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.rows.map((row) => (
                      <TableRow key={row.memberId}>
                        <TableCell>
                          <Link href={`/members/${row.memberId}`} className="font-medium hover:underline">{row.name}</Link>
                          <span className="block text-xs text-muted-foreground">{row.email}</span>
                        </TableCell>
                        <TableCell>{row.tierName}</TableCell>
                        <TableCell>{formatLongDate(row.renewalDate)}<span className="block text-xs text-muted-foreground">{daysText(row.daysUntil)}</span></TableCell>
                        <TableCell>{STAGE_WINDOWS[row.stage].label}</TableCell>
                        <TableCell>
                          {row.outcome === "send"
                            ? <Badge className="bg-green-500/15 text-green-600 border-green-500/20" variant="outline">Will be emailed</Badge>
                            : <span className="text-sm text-muted-foreground">{OUTCOME_LABEL[row.outcome] ?? row.outcome}</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold">Email wording</h2>
              <p className="text-sm text-muted-foreground">Please read each email before turning the sequence on.</p>
            </div>
            {templates.map((t) => <TemplateEditor key={t.stage} template={t} />)}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recently sent</CardTitle>
              <CardDescription>Delivery status for each message is in the <Link href="/outbox" className="underline">Outbox</Link>.</CardDescription>
            </CardHeader>
            <CardContent>
              {!recent || recent.length === 0 ? (
                <p className="text-sm text-muted-foreground">No renewal emails yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Member</TableHead><TableHead>Email</TableHead><TableHead>Term ending</TableHead><TableHead>Queued</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {recent.map((s) => (
                      <TableRow key={s._id}>
                        <TableCell><Link href={`/members/${s.memberId}`} className="hover:underline">{s.name}</Link></TableCell>
                        <TableCell>{STAGE_WINDOWS[s.stage].label}</TableCell>
                        <TableCell>{formatLongDate(s.termEnd)}</TableCell>
                        <TableCell>{new Date(s.sentAt).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </RoleGuard>
  );
}
