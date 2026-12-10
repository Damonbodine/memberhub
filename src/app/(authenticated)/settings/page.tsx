"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { RoleGuard } from "@/components/role-guard";
import { OrgSettingsForm } from "@/components/org-settings-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Layers, Mail } from "lucide-react";

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex gap-2">
        <code className="flex-1 overflow-x-auto whitespace-nowrap rounded-md border bg-muted/40 px-3 py-2 text-xs">{value}</code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );
  const joinUrl = `${origin}/join`;
  const embed = `<iframe src="${origin}/join?embed=1" title="Become a member" width="100%" height="1100" style="border:0"></iframe>`;

  return (
    <RoleGuard allowedRoles={["Admin"]}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
          <div className="flex gap-2">
            <Link href="/settings/tiers"><Button variant="outline"><Layers className="mr-2 h-4 w-4" />Membership tiers</Button></Link>
            <Link href="/renewal-emails"><Button variant="outline"><Mail className="mr-2 h-4 w-4" />Renewal emails</Button></Link>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Public join page</CardTitle>
            <CardDescription>
              Share this link, or paste the embed code into your website, so new members can apply. Applications show up
              as pending dues; mark them paid when the money arrives and the membership starts automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {origin && (
              <>
                <CopyField label="Join link" value={joinUrl} />
                <CopyField label="Embed code" value={embed} />
                <a href="/join" target="_blank" rel="noreferrer" className="text-sm text-primary underline">Open the join page</a>
              </>
            )}
          </CardContent>
        </Card>

        <OrgSettingsForm />
      </div>
    </RoleGuard>
  );
}
