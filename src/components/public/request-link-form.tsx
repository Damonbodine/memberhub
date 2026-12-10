"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { FormMessage } from "@/components/public/public-shell";

/** "Email me my membership link". The answer is the same whether or not the email is on file. */
export function RequestLinkForm() {
  const requestLink = useMutation(api.publicPortal.requestPortalLink);
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSending(true);
    try {
      await requestLink({ email, website: website || undefined });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <FormMessage tone="success">
        If that email belongs to a member, a link is on its way. It can take a few minutes to arrive.
      </FormMessage>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="linkEmail">Your email</Label>
        <div className="flex gap-2">
          <Input id="linkEmail" type="email" required maxLength={254} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" variant="outline" disabled={sending || !email}>{sending ? "Sending..." : "Email my link"}</Button>
        </div>
      </div>
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="linkWebsite">Website</label>
        <input id="linkWebsite" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </form>
  );
}
