import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.cron(
  "checkOverduePayments",
  "0 1 * * *",
  internal.cronHandlers.checkOverduePayments,
);

crons.cron(
  "checkLapsedRenewals",
  "0 2 * * *",
  internal.cronHandlers.checkLapsedRenewals,
);

crons.cron(
  "sendRenewalReminders",
  "0 9 * * *",
  internal.cronHandlers.sendRenewalReminders,
);

// Automated renewal emails (60/30/7 days before, expiry day, 30 days lapsed).
// Does nothing until an Admin turns the sequence on in Renewal Emails.
crons.cron(
  "sendRenewalEmails",
  "0 15 * * *",
  internal.renewalEmails.runDaily,
  {},
);

crons.cron(
  "pruneRateLimits",
  "30 3 * * *",
  internal.renewalEmails.pruneRateLimits,
);

export default crons;
