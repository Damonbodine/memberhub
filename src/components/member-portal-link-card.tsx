"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { errorMessage } from "@/lib/errors";

const STATUS_TEXT: Record<string, string> = {
  queued: "queued",
  sending: "sending",
  sent: "sent",
  logged: "logged only (email delivery is not set up)",
  held: "held (email is paused)",
  failed: "failed",
};

/** Staff card for a member's private page link and email preference. Never shows the link itself. */
export function MemberPortalLinkCard({ memberId }: { memberId: Id<"members"> }) {
  const status = useQuery(api.portalAdmin.status, { memberId });
  const sendLink = useMutation(api.portalAdmin.sendLink);
  const rotateLink = useMutation(api.portalAdmin.rotateLink);
  const setOptOut = useMutation(api.portalAdmin.setEmailOptOut);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  if (!status) return null;

  const run = async (fn: () => Promise<string>) => {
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

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle>Member page link</CardTitle>
        <CardDescription>
          A private link where the member can see their status and receipts, renew, and update contact details without
          signing in.{" "}
          {status.lastLinkEmailAt
            ? `Last emailed ${new Date(status.lastLinkEmailAt).toLocaleDateString()} (${STATUS_TEXT[status.lastLinkEmailStatus ?? ""] ?? status.lastLinkEmailStatus}).`
            : status.hasLink
              ? "The link exists but has not been emailed on its own."
              : "No link yet; one is created when you first email it."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!status.emailValid && <p className="text-sm text-destructive">This member has no valid email address, so links and reminders can&apos;t be sent.</p>}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={busy || !status.emailValid}
            onClick={() => run(async () => { await sendLink({ memberId }); return "Link emailed. Check the Outbox for delivery."; })}
          >
            Email their link
          </Button>
          {status.hasLink && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("Replace this member's link? The old link stops working immediately, including links in emails already sent.")) return;
                void run(async () => {
                  await rotateLink({ memberId, email: status.emailValid });
                  return status.emailValid ? "Old link turned off. The new link was emailed." : "Old link turned off.";
                });
              }}
            >
              Replace link
            </Button>
          )}
        </div>
        <label className="flex items-start gap-3 text-sm">
          <Checkbox
            checked={status.emailOptOut}
            disabled={busy}
            onCheckedChange={(c) => run(async () => {
              await setOptOut({ memberId, optOut: c === true });
              return c === true ? "Renewal reminder emails turned off for this member." : "Renewal reminder emails turned back on.";
            })}
            className="mt-0.5"
          />
          <span>
            <span className="font-medium">Opted out of renewal reminder emails</span>
            <span className="block text-muted-foreground">Receipts and links staff send are still delivered.</span>
          </span>
        </label>
        {notice && <p className={notice.tone === "error" ? "text-sm text-destructive" : "text-sm text-green-600"}>{notice.text}</p>}
      </CardContent>
    </Card>
  );
}
