"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { ReceiptView } from "@/components/receipts/receipt-view";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export default function DuesReceiptPage() {
  const params = useParams<{ id: string }>();
  const receipt = useQuery(api.receipts.getForStaff, params.id ? { paymentId: params.id as Id<"duesPayments"> } : "skip");
  const back = (
    <Link href={`/dues/${params.id}`} className="mr-auto">
      <Button variant="ghost"><ArrowLeft className="mr-2 h-4 w-4" />Back to payment</Button>
    </Link>
  );

  if (receipt === undefined) {
    return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>;
  }
  if (receipt === null) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-muted-foreground">There is no receipt for this payment. Receipts exist once dues are marked paid.</p>
      </div>
    );
  }
  return <ReceiptView receipt={receipt} actions={back} />;
}
