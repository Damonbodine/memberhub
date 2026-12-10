import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getCurrentMember, isStaff, requireStaff } from "./authHelpers";
import { buildReceipt, type ReceiptData } from "./lib/receipt";
import { queueReceiptEmail } from "./lib/memberEmails";

/** Receipt for staff, or for the signed-in member who made the payment. */
export const getForStaff = query({
  args: { paymentId: v.id("duesPayments") },
  handler: async (ctx, args): Promise<ReceiptData | null> => {
    const caller = await getCurrentMember(ctx);
    if (!caller) return null;
    const payment = await ctx.db.get(args.paymentId);
    if (!payment) return null;
    const allowed = (isStaff(caller) && caller.status === "Active") || payment.memberId === caller._id;
    if (!allowed) return null;
    return await buildReceipt(ctx, payment);
  },
});

/** Email (or re-email) the receipt for a Paid payment. */
export const emailReceipt = mutation({
  args: { paymentId: v.id("duesPayments") },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const payment = await ctx.db.get(args.paymentId);
    if (!payment) throw new Error("Payment not found");
    if (payment.status !== "Paid") throw new Error("Only paid dues have a receipt");
    const id = await queueReceiptEmail(ctx, payment, staff._id);
    if (!id) throw new Error("This member has no email address on file");
    await ctx.db.insert("auditLogs", {
      userId: staff._id,
      action: "Payment",
      entityType: "duesPayments",
      entityId: payment._id,
      details: "Emailed the dues receipt",
      createdAt: Date.now(),
    });
  },
});
