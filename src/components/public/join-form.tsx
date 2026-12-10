"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

export function JoinForm({ embed }: { embed: boolean }) {
  const info = useQuery(api.publicPortal.joinInfo);
  const join = useMutation(api.publicPortal.join);

  const [tierId, setTierId] = useState<string>("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [website, setWebsite] = useState("");
  const [preference, setPreference] = useState<PaymentPreference>("AtDoor");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (info === undefined) return <PublicShell embed={embed}><PageSpinner /></PublicShell>;

  if (!info.open) {
    return (
      <PublicShell orgName={info.orgName} embed={embed}>
        <Card>
          <CardHeader><CardTitle>Membership sign-up</CardTitle></CardHeader>
          <CardContent className="space-y-6">
            <p className="text-muted-foreground">Online sign-up is closed right now. Please contact us to join.</p>
            <RequestLinkForm />
          </CardContent>
        </Card>
      </PublicShell>
    );
  }

  const selected = info.tiers.find((t) => t._id === tierId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selected) {
      setError("Please choose a membership type.");
      return;
    }
    setSubmitting(true);
    try {
      await join({
        firstName,
        lastName,
        email,
        phone: phone || undefined,
        address: address || undefined,
        city: city || undefined,
        state: state || undefined,
        zipCode: zipCode || undefined,
        tierId,
        paymentPreference: preference,
        website: website || undefined,
      });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <PublicShell orgName={info.orgName} embed={embed}>
        <Card>
          <CardHeader><CardTitle>Thank you!</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>We&apos;ve received your application. Please check your email for a confirmation with next steps and a link to your membership page.</p>
            <p className="text-muted-foreground">
              Your membership starts once we receive your dues. No payment was taken online.
              If you don&apos;t see the email in a few minutes, check your spam folder.
            </p>
          </CardContent>
        </Card>
      </PublicShell>
    );
  }

  return (
    <PublicShell orgName={info.orgName} embed={embed}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Become a member</h1>
          <p className="text-muted-foreground">Choose a membership, tell us about yourself, and pick how you&apos;d like to pay.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6" noValidate>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium mb-2">Membership type</legend>
            {info.tiers.length === 0 && <p className="text-sm text-muted-foreground">No memberships are available right now.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {info.tiers.map((tier) => (
                <label
                  key={tier._id}
                  className={cn(
                    "flex flex-col gap-1 rounded-lg border p-4 text-sm",
                    tier.full ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                    tierId === tier._id ? "border-primary bg-primary/5" : "border-border"
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium">
                      <input
                        type="radio"
                        name="tier"
                        value={tier._id}
                        disabled={tier.full}
                        checked={tierId === tier._id}
                        onChange={() => setTierId(tier._id)}
                        className="accent-[var(--color-primary)]"
                      />
                      {tier.name}
                    </span>
                    <span className="font-semibold">{money(tier.annualDuesAmount)}<span className="text-xs font-normal text-muted-foreground">/year</span></span>
                  </span>
                  {tier.description && <span className="text-muted-foreground">{tier.description}</span>}
                  {tier.benefitsDescription && <span className="text-xs text-muted-foreground whitespace-pre-line">{tier.benefitsDescription}</span>}
                  {tier.full && <span className="text-xs text-warning">Full right now</span>}
                </label>
              ))}
            </div>
          </fieldset>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your details</CardTitle>
              <CardDescription>We use these for your membership record and receipts.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="firstName">First name</Label><Input id="firstName" required maxLength={80} autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="lastName">Last name</Label><Input id="lastName" required maxLength={80} autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} /></div>
              <div className="space-y-2 sm:col-span-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" required maxLength={254} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div className="space-y-2 sm:col-span-2"><Label htmlFor="phone">Phone (optional)</Label><Input id="phone" type="tel" maxLength={30} autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              <div className="space-y-2 sm:col-span-2"><Label htmlFor="address">Street address (optional)</Label><Input id="address" maxLength={200} autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="city">City</Label><Input id="city" maxLength={100} autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} /></div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2"><Label htmlFor="state">State</Label><Input id="state" maxLength={50} autoComplete="address-level1" value={state} onChange={(e) => setState(e.target.value)} /></div>
                <div className="space-y-2"><Label htmlFor="zipCode">ZIP</Label><Input id="zipCode" maxLength={20} autoComplete="postal-code" value={zipCode} onChange={(e) => setZipCode(e.target.value)} /></div>
              </div>
              {/* Honeypot: hidden from people and screen readers. */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label htmlFor="website">Website</label>
                <input id="website" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          <PaymentChoice value={preference} onChange={setPreference} />
          {info.paymentInstructions && (
            <FormMessage tone="info"><span className="whitespace-pre-line">{info.paymentInstructions}</span></FormMessage>
          )}

          {error && <FormMessage tone="error">{error}</FormMessage>}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={submitting || !firstName || !lastName || !email || !tierId}>
              {submitting ? "Sending..." : selected ? `Join as ${selected.name} (${money(selected.annualDuesAmount)})` : "Join"}
            </Button>
            <span className="text-xs text-muted-foreground">No payment is taken online.</span>
          </div>
        </form>

        {!embed && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Already a member?</CardTitle>
              <CardDescription>We&apos;ll email you a private link to check your status, renew and see receipts.</CardDescription>
            </CardHeader>
            <CardContent><RequestLinkForm /></CardContent>
          </Card>
        )}
      </div>
    </PublicShell>
  );
}
