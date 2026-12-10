"use client";

import type { ReceiptData } from "@convex/lib/receipt";
import { formatLongDate } from "@convex/lib/templates";
import { Button } from "@/components/ui/button";

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}

/** Printable dues receipt. Light on screen and on paper so it prints cleanly. */
export function ReceiptView({ receipt, actions }: { receipt: ReceiptData; actions?: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        {actions}
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
      </div>
      <article className="receipt-print mx-auto max-w-2xl rounded-lg border bg-white p-8 text-gray-900 shadow-sm print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-6">
          <div>
            <p className="text-xl font-semibold">{receipt.org.name}</p>
            {receipt.org.addressLines.map((line) => (
              <p key={line} className="text-sm text-gray-600">{line}</p>
            ))}
            {receipt.org.email && <p className="text-sm text-gray-600">{receipt.org.email}</p>}
            {receipt.org.phone && <p className="text-sm text-gray-600">{receipt.org.phone}</p>}
            {receipt.org.taxId && <p className="text-sm text-gray-600">EIN {receipt.org.taxId}</p>}
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold uppercase tracking-wide">Dues receipt</p>
            <p className="text-sm text-gray-600">No. {receipt.receiptNumber}</p>
            {receipt.paymentDate && <p className="text-sm text-gray-600">{formatLongDate(receipt.paymentDate)}</p>}
          </div>
        </header>

        <section className="grid gap-6 py-6 sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Received from</p>
            <p className="font-medium">{receipt.memberName}</p>
            {receipt.memberAddress.map((line) => (
              <p key={line} className="text-sm text-gray-600">{line}</p>
            ))}
            <p className="text-sm text-gray-600">{receipt.memberEmail}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Payment</p>
            <p className="text-sm">Method: {receipt.paymentMethod ?? "Not recorded"}</p>
            <p className="text-sm">Status: Paid</p>
          </div>
        </section>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-gray-500">
              <th className="py-2 font-medium">Description</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-gray-100">
              <td className="py-3">
                {receipt.tierName} membership dues
                <span className="block text-gray-500">
                  {formatLongDate(receipt.periodStart)} to {formatLongDate(receipt.periodEnd)}
                </span>
              </td>
              <td className="py-3 text-right">{money(receipt.amount)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td className="pt-3 text-right font-semibold">Total paid</td>
              <td className="pt-3 text-right font-semibold">{money(receipt.amount)}</td>
            </tr>
          </tfoot>
        </table>

        <p className="mt-8 border-t border-gray-200 pt-4 text-xs text-gray-600">{receipt.taxLine}</p>
        <p className="mt-2 text-xs text-gray-600">Thank you for your membership.</p>
      </article>
    </div>
  );
}
