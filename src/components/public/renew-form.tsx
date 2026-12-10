"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { formatLongDate } from "@convex/lib/templates";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/errors";
import {
  FormMessage,
  money,
  PageSpinner,
  PaymentChoice,
  PublicShell,
  type PaymentPreference,
} from "@/components/public/public-shell";
import { RequestLinkForm } from "@/components/public/request-link-form";

export function InvalidLink() {
  return (
    <PublicShell>
      <Card>
        <CardHeader>
          <CardTitle>This link isn&apos;t working</CardTitle>
          <CardDescription>It may be mistyped, or it was replaced by a newer link. Enter your email and we&apos;ll send you a fresh one.</CardDescription>
        </CardHeader>
        <CardContent><RequestLinkForm /></CardContent>
      </Card>
    </PublicShell>
  );
}

export function RenewForm({ token }: { token: string }) {
  const info = useQuery(api.publicPortal.renewInfo, { token });
  const requestRenewal = useMutation(api.publicPortal.requestRenewal);
  const [tierId, setTierId] = useState<string | null>(null);
  const [preference, setPreference] = useState<PaymentPreference>("AtDoor");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<"sent" | "alreadyPending" | null>(null);

  if (info === undefined) return <PublicShell><PageSpinner /></PublicShell>;
  if (info === null) return <InvalidLink />;

  const chosenId = tierId ?? info.currentTierId;
  const chosen = info.tiers.find((t) => t._id === chosenId);
  const portalHref = `/m/${encodeURIComponent(token)}`;

  if (!info.canRenew) {
    return (
      <PublicShell orgName={info.orgName}>
        <Card>
          <CardHeader><CardTitle>Renew your membership</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{info.currentTierName === "Lifetime" ? "You have a Lifetime membership, so there's nothing to renew." : "Please contact us to renew your membership."}</p>
            <Link href={portalHref} className="text-primary underline">Go to your membership page</Link>
          </CardContent>
        </Card>
      </PublicShell>
    );
  }

  if (result || info.pending) {
    const pending = info.pending;
    return (
      <PublicShell orgName={info.orgName}>
        <Card>
          <CardHeader><CardTitle>{result === "sent" ? "Thank you for renewing!" : "Your renewal is in"}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              We&apos;ve recorded your renewal{pending ? ` for ${formatLongDate(pending.periodStart)} to ${formatLongDate(pending.periodEnd)} (${money(pending.amount)})` : ""}.
              Your membership is extended as soon as we receive your dues, and we&apos;ll email your receipt.
            </p>
            {info.paymentInstructions && <FormMessage tone="info"><span className="whitespace-pre-line">{info.paymentInstructions}</span></FormMessage>}
            <Link href={portalHref} className="text-primary underline">Go to your membership page</Link>
          </CardContent>
        </Card>
      </PublicShell>
    );
  }

  const expired = info.renewalDate < Date.now();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen) {
      setError("Please choose a membership type.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await requestRenewal({ token, tierId: chosen._id, paymentPreference: preference });
      setResult(res.alreadyPending ? "alreadyPending" : "sent");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicShell orgName={info.orgName}>
      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Renew your membership</h1>
          <p className="text-muted-foreground">
            Hi {info.firstName}. Your {info.currentTierName ?? ""} membership {expired ? "expired" : "expires"} on {formatLongDate(info.renewalDate)}.
            Renewing covers {formatLongDate(info.nextPeriod.start)} to {formatLongDate(info.nextPeriod.end)}.
          </p>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium mb-2">Membership type</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {info.tiers.map((tier) => (
              <label
                key={tier._id}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border p-4 text-sm",
                  tier.full ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                  chosenId === tier._id ? "border-primary bg-primary/5" : "border-border"
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name="tier"
                      value={tier._id}
                      disabled={tier.full}
                      checked={chosenId === tier._id}
                      onChange={() => setTierId(tier._id)}
                      className="accent-[var(--color-primary)]"
                    />
                    {tier.name}
                    {tier._id === info.currentTierId && <span className="text-xs text-muted-foreground">(current)</span>}
                  </span>
                  <span className="font-semibold">{money(tier.annualDuesAmount)}<span className="text-xs font-normal text-muted-foreground">/year</span></span>
                </span>
                {tier.description && <span className="text-muted-foreground">{tier.description}</span>}
                {tier.full && <span className="text-xs text-warning">Full right now</span>}
              </label>
            ))}
          </div>
        </fieldset>

        <PaymentChoice value={preference} onChange={setPreference} />
        {info.paymentInstructions && <FormMessage tone="info"><span className="whitespace-pre-line">{info.paymentInstructions}</span></FormMessage>}
        {error && <FormMessage tone="error">{error}</FormMessage>}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={submitting || !chosen}>
            {submitting ? "Sending..." : chosen ? `Renew as ${chosen.name} (${money(chosen.annualDuesAmount)})` : "Renew"}
          </Button>
          <Link href={portalHref} className="text-sm text-muted-foreground underline">Back to my membership</Link>
        </div>
      </form>
    </PublicShell>
  );
}
