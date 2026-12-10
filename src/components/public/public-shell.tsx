import { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PublicShell({
  orgName,
  children,
  embed = false,
  wide = false,
}: {
  orgName?: string | null;
  children: ReactNode;
  embed?: boolean;
  wide?: boolean;
}) {
  if (embed) return <div className="p-4">{children}</div>;
  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className={cn("mx-auto px-6 py-4", wide ? "max-w-4xl" : "max-w-2xl")}>
          <p className="text-lg font-semibold text-primary">{orgName || " "}</p>
        </div>
      </header>
      <main className={cn("mx-auto px-6 py-8", wide ? "max-w-4xl" : "max-w-2xl")}>{children}</main>
    </div>
  );
}

export function PageSpinner() {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
    </div>
  );
}

export function FormMessage({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-4 py-3 text-sm",
        tone === "error" && "border-destructive/40 bg-destructive/10 text-destructive",
        tone === "success" && "border-green-500/30 bg-green-500/10 text-green-400",
        tone === "info" && "border-border bg-muted/40 text-muted-foreground"
      )}
    >
      {children}
    </div>
  );
}

export const PAYMENT_OPTIONS = [
  { value: "AtDoor", label: "Pay in person", help: "Cash or check at our next event or the office." },
  { value: "Check", label: "Mail a check", help: "Where to send it is in your confirmation email." },
  { value: "Invoice", label: "Send me an invoice", help: "We'll email you an invoice." },
] as const;

export type PaymentPreference = (typeof PAYMENT_OPTIONS)[number]["value"];

export function PaymentChoice({
  value,
  onChange,
}: {
  value: PaymentPreference;
  onChange: (v: PaymentPreference) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium mb-2">How would you like to pay?</legend>
      {PAYMENT_OPTIONS.map((opt) => (
        <label
          key={opt.value}
          className={cn(
            "flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm",
            value === opt.value ? "border-primary bg-primary/5" : "border-border"
          )}
        >
          <input
            type="radio"
            name="paymentPreference"
            value={opt.value}
            checked={value === opt.value}
            onChange={() => onChange(opt.value)}
            className="mt-1 accent-[var(--color-primary)]"
          />
          <span>
            <span className="font-medium">{opt.label}</span>
            <span className="block text-muted-foreground">{opt.help}</span>
          </span>
        </label>
      ))}
      <p className="text-xs text-muted-foreground">
        We don&apos;t take card payments online. Nothing is charged now.
      </p>
    </fieldset>
  );
}

export function money(amount: number): string {
  return `$${amount.toFixed(2)}`;
}
