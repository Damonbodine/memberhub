"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { errorMessage } from "@/lib/errors";

type Method = NonNullable<Doc<"duesPayments">["paymentMethod"]>;
const METHODS: { value: Method; label: string }[] = [
  { value: "Check", label: "Check" },
  { value: "Cash", label: "Cash" },
  { value: "BankTransfer", label: "Bank transfer" },
  { value: "CreditCard", label: "Credit card (in person)" },
  { value: "Online", label: "Online" },
  { value: "Other", label: "Other" },
];

const PREFERENCE_LABEL: Record<string, string> = {
  AtDoor: "Will pay in person",
  Check: "Will mail a check",
  Invoice: "Asked for an invoice",
};

function todayInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Staff panel on the payment page: record the money, then reach the receipt. */
export function PaymentStaffActions({ payment }: { payment: Doc<"duesPayments"> }) {
  const update = useMutation(api.duesPayments.update);
  const emailReceipt = useMutation(api.receipts.emailReceipt);
  const [method, setMethod] = useState<Method>(payment.paymentPreference === "Check" ? "Check" : "Cash");
  const [date, setDate] = useState(todayInput());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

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

  const noticeEl = notice && (
    <p className={notice.tone === "error" ? "text-sm text-destructive" : "text-sm text-green-600"}>{notice.text}</p>
  );

  if (payment.status === "Paid") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Receipt</CardTitle>
          <CardDescription>
            {payment.receiptEmailedAt
              ? `Receipt emailed ${new Date(payment.receiptEmailedAt).toLocaleDateString()}.`
              : "The receipt has not been emailed yet."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Link href={`/dues/${payment._id}/receipt`}><Button variant="outline">View or print receipt</Button></Link>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => run(async () => { await emailReceipt({ paymentId: payment._id }); return "Receipt queued. Check the Outbox for delivery."; })}
            >
              {payment.receiptEmailedAt ? "Email receipt again" : "Email receipt"}
            </Button>
          </div>
          {noticeEl}
        </CardContent>
      </Card>
    );
  }

  if (payment.status !== "Pending" && payment.status !== "Overdue") return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Record payment</CardTitle>
        <CardDescription>
          {payment.paymentPreference ? `${PREFERENCE_LABEL[payment.paymentPreference]}. ` : ""}
          Marking this paid extends the membership to the end of the period, activates a new applicant, and emails a receipt.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Paid by</Label>
            <Select value={method} onValueChange={(v) => v && setMethod(v as Method)}>
              <SelectTrigger><SelectValue>{(v: string) => METHODS.find((m) => m.value === v)?.label ?? v}</SelectValue></SelectTrigger>
              <SelectContent>
                {METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="paidOn">Date received</Label>
            <Input id="paidOn" type="date" value={date} max={todayInput()} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy || !date}
            onClick={() => run(async () => {
              const [y, m, d] = date.split("-").map(Number);
              await update({ id: payment._id, status: "Paid", paymentMethod: method, paymentDate: new Date(y, m - 1, d, 12).getTime() });
              return "Marked paid. The membership is updated and the receipt is on its way.";
            })}
          >
            Mark paid (${payment.amount.toFixed(2)})
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Waive these dues? The membership will not be extended and no receipt is sent.")) return;
              void run(async () => { await update({ id: payment._id, status: "Waived" }); return "Dues waived."; });
            }}
          >
            Waive
          </Button>
        </div>
        {noticeEl}
      </CardContent>
    </Card>
  );
}
