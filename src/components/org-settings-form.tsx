"use client";

import { useState, useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errors";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"] as const;

export function OrgSettingsForm() {
  const settings = useQuery(api.orgSettings.get);
  const updateSettings = useMutation(api.orgSettings.update);

  const [orgName, setOrgName] = useState("");
  const [orgEmail, setOrgEmail] = useState("");
  const [orgPhone, setOrgPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [membershipYearStart, setMembershipYearStart] = useState("January");
  const [gracePeriodDays, setGracePeriodDays] = useState("30");
  const [firstReminderDays, setFirstReminderDays] = useState("60");
  const [secondReminderDays, setSecondReminderDays] = useState("30");
  const [finalReminderDays, setFinalReminderDays] = useState("7");
  const [publicJoinEnabled, setPublicJoinEnabled] = useState(true);
  const [paymentInstructions, setPaymentInstructions] = useState("");
  const [duesTaxDeductible, setDuesTaxDeductible] = useState(false);
  const [taxId, setTaxId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setOrgName(settings.orgName ?? "");
      setOrgEmail(settings.orgEmail ?? "");
      setOrgPhone(settings.orgPhone ?? "");
      setAddress(settings.address ?? "");
      setCity(settings.city ?? "");
      setState(settings.state ?? "");
      setZipCode(settings.zipCode ?? "");
      setMembershipYearStart(settings.membershipYearStart ?? "January");
      setGracePeriodDays(settings.gracePeriodDays?.toString() ?? "30");
      setFirstReminderDays(settings.firstReminderDays?.toString() ?? "60");
      setSecondReminderDays(settings.secondReminderDays?.toString() ?? "30");
      setFinalReminderDays(settings.finalReminderDays?.toString() ?? "7");
      setPublicJoinEnabled(settings.publicJoinEnabled !== false);
      setPaymentInstructions(settings.paymentInstructions ?? "");
      setDuesTaxDeductible(settings.duesTaxDeductible === true);
      setTaxId(settings.taxId ?? "");
    }
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setSaved(false);
    setError(null);
    try {
      await updateSettings({
        orgName: orgName || undefined,
        orgEmail: orgEmail || undefined,
        orgPhone: orgPhone || undefined,
        address: address || undefined,
        city: city || undefined,
        state: state || undefined,
        zipCode: zipCode || undefined,
        membershipYearStart: membershipYearStart as typeof MONTHS[number],
        gracePeriodDays: parseInt(gracePeriodDays),
        firstReminderDays: parseInt(firstReminderDays),
        secondReminderDays: parseInt(secondReminderDays),
        finalReminderDays: parseInt(finalReminderDays),
        publicJoinEnabled,
        paymentInstructions: paymentInstructions.trim(),
        duesTaxDeductible,
        taxId: taxId.trim(),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (error) {
      console.error("Failed to save settings:", error);
      setError(errorMessage(error, "Could not save settings."));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (settings === undefined) {
    return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>;
  }

  return (
    <Card>
      <CardHeader><CardTitle>Organization Settings</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="orgName">Organization Name</Label><Input id="orgName" value={orgName} onChange={(e) => setOrgName(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="orgEmail">Email</Label><Input id="orgEmail" type="email" value={orgEmail} onChange={(e) => setOrgEmail(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="orgPhone">Phone</Label><Input id="orgPhone" value={orgPhone} onChange={(e) => setOrgPhone(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="address">Address</Label><Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="city">City</Label><Input id="city" value={city} onChange={(e) => setCity(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="state">State</Label><Input id="state" value={state} onChange={(e) => setState(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="zipCode">ZIP Code</Label><Input id="zipCode" value={zipCode} onChange={(e) => setZipCode(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="membershipYearStart">Membership Year Start</Label><Select value={membershipYearStart} onValueChange={(v) => setMembershipYearStart(v ?? "January")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{MONTHS.map((m) => (<SelectItem key={m} value={m}>{m}</SelectItem>))}</SelectContent></Select></div>
          </div>
          <div className="space-y-4">
            <h3 className="text-lg font-medium">In-app Renewal Notices</h3>
            <p className="text-sm text-muted-foreground">When members who sign in to MemberHub see renewal notices. Renewal emails have their own schedule under Renewal Emails.</p>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="gracePeriodDays">Grace Period (days)</Label><Input id="gracePeriodDays" type="number" min="0" value={gracePeriodDays} onChange={(e) => setGracePeriodDays(e.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="firstReminderDays">First Reminder (days before)</Label><Input id="firstReminderDays" type="number" min="0" value={firstReminderDays} onChange={(e) => setFirstReminderDays(e.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="secondReminderDays">Second Reminder (days before)</Label><Input id="secondReminderDays" type="number" min="0" value={secondReminderDays} onChange={(e) => setSecondReminderDays(e.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="finalReminderDays">Final Reminder (days before)</Label><Input id="finalReminderDays" type="number" min="0" value={finalReminderDays} onChange={(e) => setFinalReminderDays(e.target.value)} /></div>
            </div>
          </div>
          <div className="space-y-4">
            <h3 className="text-lg font-medium">Joining, Payments and Receipts</h3>
            <label className="flex items-start gap-3 text-sm">
              <Checkbox checked={publicJoinEnabled} onCheckedChange={(c) => setPublicJoinEnabled(c === true)} className="mt-0.5" />
              <span><span className="font-medium">Accept applications on the public join page</span><span className="block text-muted-foreground">Turn off to show &quot;not accepting applications online right now&quot; instead of the form.</span></span>
            </label>
            <div className="space-y-2">
              <Label htmlFor="paymentInstructions">Payment instructions</Label>
              <Textarea id="paymentInstructions" rows={3} maxLength={1000} value={paymentInstructions} onChange={(e) => setPaymentInstructions(e.target.value)} placeholder="Example: Checks payable to Example Neighbors Association, 100 Sample St, Springfield, ST 00000. Or pay at the front desk Tuesday to Friday." />
              <p className="text-xs text-muted-foreground">Shown on the join and renew pages and in confirmation emails. There is no online card payment.</p>
            </div>
            <label className="flex items-start gap-3 text-sm">
              <Checkbox checked={duesTaxDeductible} onCheckedChange={(c) => setDuesTaxDeductible(c === true)} className="mt-0.5" />
              <span><span className="font-medium">Receipts say dues are tax-deductible</span><span className="block text-muted-foreground">Leave off unless your accountant agrees. Dues usually buy member benefits, so they are rarely fully deductible; when off, receipts say so.</span></span>
            </label>
            <div className="space-y-2 md:w-1/2"><Label htmlFor="taxId">Tax ID (EIN) for receipts</Label><Input id="taxId" maxLength={30} value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="00-0000000" /></div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-4 items-center"><Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Saving..." : "Save Settings"}</Button>{saved && <span className="text-sm text-green-600">Settings saved successfully</span>}</div>
        </form>
      </CardContent>
    </Card>
  );
}