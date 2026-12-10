// Dues receipt data, shared by the staff receipt page, the member portal
// receipt page and the receipt email.

import { MutationCtx, QueryCtx } from "../_generated/server";
import { Doc } from "../_generated/dataModel";
import { resolveSettings, type ResolvedSettings } from "./portal";

type Ctx = QueryCtx | MutationCtx;

export const METHOD_LABEL: Record<NonNullable<Doc<"duesPayments">["paymentMethod"]>, string> = {
  Cash: "Cash",
  Check: "Check",
  CreditCard: "Credit card",
  BankTransfer: "Bank transfer",
  Online: "Online",
  Other: "Other",
};

export function taxDeductibilityLine(settings: Pick<ResolvedSettings, "orgName" | "duesTaxDeductible" | "taxId">): string {
  if (settings.duesTaxDeductible) {
    return (
      `${settings.orgName} is a tax-exempt organization${settings.taxId ? ` (EIN ${settings.taxId})` : ""}. ` +
      "Membership dues are tax-deductible to the extent allowed by law, less the value of any goods or services received."
    );
  }
  return (
    "Membership dues are generally not fully tax-deductible as a charitable contribution, because members receive " +
    "benefits in return. Please keep this receipt for your records and check with a tax advisor."
  );
}

export type ReceiptData = {
  paymentId: string;
  receiptNumber: string;
  amount: number;
  status: Doc<"duesPayments">["status"];
  paymentDate: number | null;
  paymentMethod: string | null;
  periodStart: number;
  periodEnd: number;
  tierName: string;
  memberName: string;
  memberEmail: string;
  memberAddress: string[];
  org: {
    name: string;
    email: string;
    phone: string | null;
    addressLines: string[];
    taxId: string | null;
  };
  taxLine: string;
};

export function addressLines(a: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
}): string[] {
  const lines: string[] = [];
  if (a.address) lines.push(a.address);
  const cityLine = [a.city, [a.state, a.zipCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  if (cityLine) lines.push(cityLine);
  return lines;
}

/** Receipt for a Paid payment; null for any other status. */
export async function buildReceipt(ctx: Ctx, payment: Doc<"duesPayments">): Promise<ReceiptData | null> {
  if (payment.status !== "Paid") return null;
  const [member, tier, settings] = await Promise.all([
    ctx.db.get(payment.memberId),
    ctx.db.get(payment.tierId),
    resolveSettings(ctx),
  ]);
  if (!member) return null;
  return {
    paymentId: payment._id,
    receiptNumber: payment.receiptNumber ?? `RCP-${payment._id.slice(-8).toUpperCase()}`,
    amount: payment.amount,
    status: payment.status,
    paymentDate: payment.paymentDate ?? null,
    paymentMethod: payment.paymentMethod ? METHOD_LABEL[payment.paymentMethod] : null,
    periodStart: payment.periodStart,
    periodEnd: payment.periodEnd,
    tierName: tier?.name ?? "Membership",
    memberName: `${member.firstName} ${member.lastName}`,
    memberEmail: member.email,
    memberAddress: addressLines(member),
    org: {
      name: settings.orgName,
      email: settings.orgEmail,
      phone: settings.orgPhone,
      addressLines: addressLines(settings),
      taxId: settings.taxId,
    },
    taxLine: taxDeductibilityLine(settings),
  };
}
