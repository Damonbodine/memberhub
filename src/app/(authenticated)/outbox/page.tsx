"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { RoleGuard } from "@/components/role-guard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/errors";

const KIND_LABEL: Record<string, string> = {
  Before60: "Renewal: 60 days before",
  Before30: "Renewal: 30 days before",
  Before7: "Renewal: 7 days before",
  ExpiryDay: "Renewal: expiry day",
  Lapsed30: "Renewal: 30 days lapsed",
  JoinReceived: "Application received",
  RenewalReceived: "Renewal request received",
  DuesReceipt: "Dues receipt",
  PortalLink: "Member page link",
};

const STATUS_STYLE: Record<string, { label: string; className: string }> = {
  queued: { label: "Queued", className: "bg-amber-500/15 text-amber-600 border-amber-500/20" },
  sending: { label: "Sending", className: "bg-amber-500/15 text-amber-600 border-amber-500/20" },
  sent: { label: "Sent", className: "bg-green-500/15 text-green-600 border-green-500/20" },
  logged: { label: "Logged, not sent", className: "bg-gray-500/15 text-gray-500 border-gray-500/20" },
  held: { label: "Held", className: "bg-blue-500/15 text-blue-500 border-blue-500/20" },
  failed: { label: "Failed", className: "bg-red-500/15 text-red-600 border-red-500/20" },
};

const FILTERS = ["all", "failed", "held", "logged", "sent", "queued"] as const;

function MessageView({ id, onClose }: { id: Id<"outbox">; onClose: () => void }) {
  const msg = useQuery(api.emails.get, { id });
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base">{msg?.subject ?? "Loading..."}</CardTitle>
            {msg && <CardDescription>To {msg.to}</CardDescription>}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
        </div>
      </CardHeader>
      <CardContent>
        {msg && (
          <>
            <pre className="whitespace-pre-wrap rounded-md border bg-muted/30 p-4 text-sm font-sans">{msg.text}</pre>
            <p className="mt-2 text-xs text-muted-foreground">Private member links are hidden here. Resend a link from the member&apos;s page if needed.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function OutboxPage() {
  const data = useQuery(api.emails.list);
  const currentUser = useQuery(api.members.getCurrentUser);
  const retry = useMutation(api.emails.retry);
  const releaseHeld = useMutation(api.emails.releaseHeld);
  const discardHeld = useMutation(api.emails.discardHeld);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [openId, setOpenId] = useState<Id<"outbox"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const isAdmin = currentUser?.role === "Admin";

  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ tone: "ok", text: await fn() });
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  if (data === undefined) {
    return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>;
  }

  const rows = filter === "all" ? data.rows : data.rows.filter((r) => r.status === filter);
  const heldCount = data.rows.filter((r) => r.status === "held").length;
  const failedCount = data.rows.filter((r) => r.status === "failed").length;

  return (
    <RoleGuard allowedRoles={["Admin", "StaffMember"]}>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Outbox</h1>
          <p className="text-sm text-muted-foreground">Every email MemberHub sends: renewal reminders, receipts, application confirmations and member page links. Newest 300.</p>
        </div>

        {!data.providerConfigured && (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-600">
            Email delivery is not set up (RESEND_API_KEY and EMAIL_FROM in the Convex environment). Messages are recorded
            here as &quot;Logged, not sent&quot; so you can read them; use Send now after setup to deliver one.
          </p>
        )}
        {!data.siteUrlConfigured && (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-600">
            SITE_URL is not set in the Convex environment, so links in emails point to a placeholder address.
          </p>
        )}
        {data.emailHold && (
          <p className="rounded-md border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-500">
            All outgoing email is paused. New messages are kept as Held. An Admin can resume email on the{" "}
            <Link href="/renewal-emails" className="underline">Renewal Emails</Link> page.
          </p>
        )}

        {heldCount > 0 && !data.emailHold && isAdmin && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{heldCount} held message{heldCount === 1 ? "" : "s"} from while email was paused</CardTitle>
              <CardDescription>Send them now, or discard them if they are out of date.</CardDescription>
            </CardHeader>
            <CardContent className="flex gap-2">
              <Button disabled={busy} onClick={() => act(async () => {
                const r = await releaseHeld({});
                return `Sending ${r.released} message${r.released === 1 ? "" : "s"}.${r.more ? " Click again for the rest." : ""}`;
              })}>Send held messages</Button>
              <Button variant="outline" disabled={busy} onClick={() => {
                if (!window.confirm("Discard all held messages? They will not be sent.")) return;
                void act(async () => { const r = await discardHeld({}); return `Discarded ${r.discarded} message${r.discarded === 1 ? "" : "s"}.`; });
              }}>Discard held messages</Button>
            </CardContent>
          </Card>
        )}

        {notice && <p className={cn("text-sm", notice.tone === "error" ? "text-destructive" : "text-green-600")}>{notice.text}</p>}

        {openId && <MessageView id={openId} onClose={() => setOpenId(null)} />}

        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : STATUS_STYLE[f].label}
              {f === "failed" && failedCount > 0 ? ` (${failedCount})` : ""}
              {f === "held" && heldCount > 0 ? ` (${heldCount})` : ""}
            </Button>
          ))}
        </div>

        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const st = STATUS_STYLE[r.status];
                const canSend = r.status === "failed" || r.status === "logged" || r.status === "held";
                return (
                  <TableRow key={r._id}>
                    <TableCell className="whitespace-nowrap text-sm">{new Date(r.sentAt ?? r._creationTime).toLocaleString()}</TableCell>
                    <TableCell>
                      {r.memberId && r.memberName ? (
                        <Link href={`/members/${r.memberId}`} className="font-medium hover:underline">{r.memberName}</Link>
                      ) : (
                        <span className="font-medium">{r.memberName ?? "Staff"}</span>
                      )}
                      <span className="block text-xs text-muted-foreground">{r.to}</span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm">{r.subject}</span>
                      <span className="block text-xs text-muted-foreground">{KIND_LABEL[r.kind] ?? r.kind}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={st.className}>{st.label}</Badge>
                      {r.error && <span className="block max-w-xs text-xs text-destructive">{r.error}</span>}
                    </TableCell>
                    <TableCell className="text-right space-x-2 whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => setOpenId(r._id)}>View</Button>
                      {canSend && (
                        <Button size="sm" variant="outline" disabled={busy || data.emailHold} onClick={() => act(async () => {
                          await retry({ id: r._id });
                          return data.providerConfigured ? "Sending." : "Queued. Without an email provider it will be logged again, not delivered.";
                        })}>Send now</Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </RoleGuard>
  );
}
