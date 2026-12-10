"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { errorMessage } from "@/lib/errors";

/** The two switches: the renewal sequence itself, and the hold on all outgoing email. */
export function SequenceStatus({
  enabled,
  emailHold,
  providerConfigured,
  isAdmin,
}: {
  enabled: boolean;
  emailHold: boolean;
  providerConfigured: boolean;
  isAdmin: boolean;
}) {
  const setEnabled = useMutation(api.renewalEmails.setEnabled);
  const setHold = useMutation(api.renewalEmails.setHold);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await fn());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Automated renewal emails are {enabled ? (emailHold ? "on, but all email is paused" : "on") : "off"}</CardTitle>
        <CardDescription>
          Once a day each member gets at most one email for the stage they are in, and never the same stage twice for the
          same membership term. Members who renew, have a renewal waiting on payment, or opted out are skipped.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!providerConfigured && (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-600">
            No email provider is set up yet (RESEND_API_KEY and EMAIL_FROM), so emails are only recorded in the{" "}
            <Link href="/outbox" className="underline">Outbox</Link>, not delivered.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {enabled ? (
            <Button variant="outline" disabled={busy} onClick={() => run(async () => { await setEnabled({ enabled: false }); return "Renewal emails paused."; })}>
              Pause renewal emails
            </Button>
          ) : (
            <Button
              disabled={busy || !isAdmin}
              title={isAdmin ? undefined : "Only an Admin can turn this on"}
              onClick={() => {
                if (!window.confirm("Turn on automated renewal emails? The daily run will email the members listed below as due today.")) return;
                void run(async () => { await setEnabled({ enabled: true }); return "Renewal emails are on. The next daily run sends them."; });
              }}
            >
              Turn on renewal emails
            </Button>
          )}
          {emailHold ? (
            <Button
              variant="outline"
              disabled={busy || !isAdmin}
              title={isAdmin ? undefined : "Only an Admin can resume email"}
              onClick={() => run(async () => {
                const r = await setHold({ hold: false });
                return r.heldWaiting ? "Email resumed. Held messages are waiting in the Outbox for you to release or discard." : "Email resumed.";
              })}
            >
              Resume all email
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("Pause ALL outgoing email (renewals, receipts, member links)? Messages will wait in the Outbox.")) return;
                void run(async () => { await setHold({ hold: true }); return "All outgoing email is paused."; });
              }}
            >
              Pause all email
            </Button>
          )}
        </div>
        {emailHold && (
          <p className="text-sm text-muted-foreground">
            While all email is paused, nothing is sent: messages are kept as held in the <Link href="/outbox" className="underline">Outbox</Link>.
          </p>
        )}
        {message && <p className="text-sm text-green-600">{message}</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
