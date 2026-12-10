"use client";


import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { MembersTable } from "@/components/members-table";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Plus, Upload } from "lucide-react";
import { ExportMembersButton } from "@/components/member-import/export-members-button";
import { useSearchParams } from "next/navigation";
import { withPreservedDemoQuery } from "@/lib/demo";

export default function MembersListPage() {
  const members = useQuery(api.members.list, {});
  const searchParams = useSearchParams();
  const currentUser = useQuery(api.members.getCurrentUser);
  const isAdmin = currentUser?.role === "Admin";

  if (members === undefined) {
    return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold tracking-tight">Members</h1>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && <ExportMembersButton />}
          {isAdmin && (
            <Link href={withPreservedDemoQuery("/members/import", searchParams)}>
              <Button variant="outline"><Upload className="mr-2 h-4 w-4" />Import</Button>
            </Link>
          )}
          <Link href={withPreservedDemoQuery("/members/new", searchParams)}>
            <Button><Plus className="mr-2 h-4 w-4" />Add Member</Button>
          </Link>
        </div>
      </div>
      <MembersTable />
    </div>
  );
}
