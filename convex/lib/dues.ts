// What happens when dues are marked Paid, from any path (staff recording a
// payment, staff marking a pending application paid, or completing a renewal).

import { MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { queueReceiptEmail } from "./memberEmails";

export function newReceiptNumber(paymentId: Id<"duesPayments">): string {
  // Time plus a slice of the document id, so two payments in the same millisecond differ.
  return `RCP-${Date.now().toString(36).toUpperCase()}-${paymentId.slice(-4).toUpperCase()}`;
}

/**
 * Extend the membership a Paid payment covers, then email the receipt.
 * Safe to call more than once for the same payment: dates only move forward,
 * and a receipt that was already emailed is not sent again.
 */
export async function applyPaidDues(
  ctx: MutationCtx,
  paymentId: Id<"duesPayments">,
  staffId?: Id<"members">
): Promise<void> {
  const payment = await ctx.db.get(paymentId);
  if (!payment || payment.status !== "Paid") return;
  const member = await ctx.db.get(payment.memberId);
  if (!member) return;
  const now = Date.now();

  const paymentPatch: Partial<Doc<"duesPayments">> = {};
  if (!payment.receiptNumber) paymentPatch.receiptNumber = newReceiptNumber(payment._id);
  if (!payment.paymentDate) paymentPatch.paymentDate = now;
  if (Object.keys(paymentPatch).length > 0) await ctx.db.patch(payment._id, { ...paymentPatch, updatedAt: now });

  const memberPatch: Partial<Doc<"members">> = {};
  const extends_ = payment.periodEnd > member.renewalDate;
  if (extends_) {
    memberPatch.renewalDate = payment.periodEnd;
    // A tier change chosen on the renewal form takes effect once paid.
    if (payment.tierId !== member.tierId) {
      const [oldTier, newTier] = await Promise.all([ctx.db.get(member.tierId), ctx.db.get(payment.tierId)]);
      if (newTier) {
        if (oldTier) await ctx.db.patch(oldTier._id, { currentMemberCount: Math.max(0, oldTier.currentMemberCount - 1) });
        await ctx.db.patch(newTier._id, { currentMemberCount: newTier.currentMemberCount + 1 });
        memberPatch.tierId = newTier._id;
      }
    }
  }
  if (payment.periodEnd > now) {
    // Lapsed members come back. New applicants from /join start here. Other
    // Inactive accounts (deactivated by an Admin, or a sign-up waiting for
    // review) are left for an Admin to activate.
    if (member.status === "Expired") memberPatch.status = "Active";
    if (member.status === "Inactive" && member.source === "PublicJoin" && member.role === "Member") {
      memberPatch.status = "Active";
    }
  }
  if (Object.keys(memberPatch).length > 0) await ctx.db.patch(member._id, memberPatch);

  // Pending renewal records this payment covers would otherwise lapse the member later.
  const newRenewalDate = memberPatch.renewalDate ?? member.renewalDate;
  const pending = await ctx.db
    .query("renewals")
    .withIndex("by_memberId", (q) => q.eq("memberId", member._id))
    .take(50);
  for (const r of pending) {
    if (r.status === "Pending" && r.renewalDate < newRenewalDate) {
      await ctx.db.patch(r._id, {
        status: "Completed",
        completedDate: now,
        processedById: staffId,
        notes: r.notes ? `${r.notes} (completed when dues were marked paid)` : "Completed when dues were marked paid",
      });
    }
  }

  if (member.clerkId) {
    await ctx.db.insert("notifications", {
      userId: member._id,
      type: "PaymentConfirmation",
      title: "Dues payment received",
      message: `Thank you! Your payment of $${payment.amount.toFixed(2)} was recorded.`,
      isRead: false,
      priority: "Normal",
      createdAt: now,
    });
  }

  const fresh = await ctx.db.get(payment._id);
  if (fresh && !fresh.receiptEmailedAt) await queueReceiptEmail(ctx, fresh, staffId);
}
