"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { ReceiptView } from "@/components/receipts/receipt-view";
import { FormMessage, PageSpinner, PublicShell } from "@/components/public/public-shell";

export function PortalReceipt({ token, paymentId }: { token: string; paymentId: string }) {
  const receipt = useQuery(api.publicPortal.portalReceipt, { token, paymentId });
  const back = (
    <Link href={`/m/${encodeURIComponent(token)}`} className="mr-auto text-sm text-primary underline">
      Back to my membership
    </Link>
  );

  if (receipt === undefined) return <PublicShell><PageSpinner /></PublicShell>;
  if (receipt === null) {
    return (
      <PublicShell>
        <div className="space-y-4">
          <FormMessage tone="error">We couldn&apos;t find that receipt. It may not be paid yet, or the link has changed.</FormMessage>
          {back}
        </div>
      </PublicShell>
    );
  }
  return (
    <div className="mx-auto max-w-3xl px-6 py-8 print:p-0">
      <ReceiptView receipt={receipt} actions={back} />
    </div>
  );
}
