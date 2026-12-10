"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { formatLongDate } from "@convex/lib/templates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/status-badge";
import { errorMessage } from "@/lib/errors";
import { FormMessage, money, PageSpinner, PublicShell } from "@/components/public/public-shell";
import { InvalidLink } from "@/components/public/renew-form";

export function MemberPortal({ token }: { token: string }) {
  const data = useQuery(api.publicPortal.portal, { token });
  const update = useMutation(api.publicPortal.updatePortalProfile);

  const [form, setForm] = useState({ phone: "", address: "", city: "", state: "", zipCode: "", emailOptOut: false });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  useEffect(() => {
    if (data && !loaded) {
      setForm({
        phone: data.member.phone,
        address: data.member.address,
        city: data.member.city,
        state: data.member.state,
        zipCode: data.member.zipCode,
        emailOptOut: data.member.emailOptOut,
      });
      setLoaded(true);
    }
  }, [data, loaded]);

  if (data === undefined) return <PublicShell><PageSpinner /></PublicShell>;
  if (data === null) return <InvalidLink />;

  const { member, tier, payments, pendingRenewal, org } = data;
  const now = Date.now();
  const daysLeft = Math.floor((member.renewalDate - now) / 86_400_000);
  const isNewApplicant = member.status === "Inactive" && payments.every((p) => p.status !== "Paid");
  const renewHref = `/renew/${encodeURIComponent(token)}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await update({
        token,
        phone: form.phone || undefined,
        address: form.address || undefined,
        city: form.city || undefined,
        state: form.state || undefined,
        zipCode: form.zipCode || undefined,
        emailOptOut: form.emailOptOut,
      });
      setMessage({ tone: "success", text: "Saved. Thank you!" });
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <PublicShell orgName={org.name} wide>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hi {member.firstName}</h1>
          <p className="text-sm text-muted-foreground">This is your private membership page. Please don&apos;t share the link.</p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-3">
              <CardTitle>{tier?.name ?? "Membership"}</CardTitle>
              <StatusBadge status={isNewApplicant ? "Pending" : member.status} />
            </div>
            <CardDescription>
              {isNewApplicant
                ? "Your application is in. Your membership starts as soon as we receive your dues."
                : member.status === "Expired" || daysLeft < 0
                  ? `Your membership expired on ${formatLongDate(member.renewalDate)}.`
                  : tier?.name === "Lifetime"
                    ? "Lifetime membership. Thank you!"
                    : `Your membership is current through ${formatLongDate(member.renewalDate)}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3 text-sm">
              <div><p className="text-muted-foreground">Member since</p><p className="font-medium">{formatLongDate(member.joinDate)}</p></div>
              {!isNewApplicant && tier?.name !== "Lifetime" && (
                <div><p className="text-muted-foreground">Expires</p><p className="font-medium">{formatLongDate(member.renewalDate)}</p></div>
              )}
              {tier && <div><p className="text-muted-foreground">Annual dues</p><p className="font-medium">{money(tier.annualDuesAmount)}</p></div>}
            </div>
            {tier?.benefitsDescription && (
              <p className="text-sm text-muted-foreground whitespace-pre-line">{tier.benefitsDescription}</p>
            )}
            {pendingRenewal ? (
              <FormMessage tone="info">
                We&apos;re waiting for your {money(pendingRenewal.amount)} payment for {formatLongDate(pendingRenewal.periodStart)} to {formatLongDate(pendingRenewal.periodEnd)}. We&apos;ll email your receipt once it&apos;s recorded.
              </FormMessage>
            ) : data.canRenew && !isNewApplicant && daysLeft <= 90 ? (
              <Link href={renewHref}><Button>{daysLeft < 0 ? "Rejoin" : "Renew my membership"}</Button></Link>
            ) : data.canRenew && !isNewApplicant ? (
              <Link href={renewHref} className="text-sm text-primary underline">Renew early</Link>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Payments and receipts</CardTitle></CardHeader>
          <CardContent>
            {payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Period</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((p) => (
                    <TableRow key={p._id}>
                      <TableCell>{formatLongDate(p.periodStart)} to {formatLongDate(p.periodEnd)}</TableCell>
                      <TableCell>{money(p.amount)}</TableCell>
                      <TableCell><StatusBadge status={p.status} /></TableCell>
                      <TableCell className="text-right">
                        {p.hasReceipt ? (
                          <Link className="text-primary underline" href={`/m/${encodeURIComponent(token)}/receipt/${p._id}`}>
                            {p.receiptNumber ?? "View"}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">Not yet</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Contact details and email preferences</CardTitle>
            <CardDescription>
              We send renewal reminders to {member.email}. To change your name or email address, contact us{org.email ? ` at ${org.email}` : ""}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2"><Label htmlFor="phone">Phone</Label><Input id="phone" type="tel" maxLength={30} value={form.phone} onChange={set("phone")} /></div>
                <div className="space-y-2 sm:col-span-2"><Label htmlFor="address">Street address</Label><Input id="address" maxLength={200} value={form.address} onChange={set("address")} /></div>
                <div className="space-y-2"><Label htmlFor="city">City</Label><Input id="city" maxLength={100} value={form.city} onChange={set("city")} /></div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2"><Label htmlFor="state">State</Label><Input id="state" maxLength={50} value={form.state} onChange={set("state")} /></div>
                  <div className="space-y-2"><Label htmlFor="zipCode">ZIP</Label><Input id="zipCode" maxLength={20} value={form.zipCode} onChange={set("zipCode")} /></div>
                </div>
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 accent-[var(--color-primary)]"
                  checked={!form.emailOptOut}
                  onChange={(e) => setForm((f) => ({ ...f, emailOptOut: !e.target.checked }))}
                />
                <span>
                  <span className="font-medium">Email me renewal reminders</span>
                  <span className="block text-muted-foreground">Receipts and links you ask for are always sent.</span>
                </span>
              </label>
              {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
              <Button type="submit" variant="outline" disabled={saving}>{saving ? "Saving..." : "Save changes"}</Button>
            </form>
          </CardContent>
        </Card>

        {(org.email || org.phone) && (
          <p className="text-sm text-muted-foreground">
            Questions? Contact {org.name}{org.email ? ` at ${org.email}` : ""}{org.phone ? `${org.email ? " or" : " at"} ${org.phone}` : ""}.
          </p>
        )}
      </div>
    </PublicShell>
  );
}
