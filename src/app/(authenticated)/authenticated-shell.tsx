"use client";

import { useEffect } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { UserButton } from "@clerk/nextjs";
import { api } from "@convex/_generated/api";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { DemoMode } from "@/components/demo-mode";

export function AuthenticatedShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated } = useConvexAuth();
  const currentUser = useQuery(api.members.getCurrentUser, isAuthenticated ? {} : "skip");
  const claimOrCreate = useMutation(api.members.claimOrCreate);

  useEffect(() => {
    if (isAuthenticated && currentUser === null) {
      claimOrCreate({}).catch(console.error);
    }
  }, [isAuthenticated, currentUser, claimOrCreate]);

  if (currentUser && currentUser.status !== "Active") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <p className="text-base font-semibold">Waiting for access</p>
          <p className="text-sm text-muted-foreground">
            {currentUser.status === "Inactive"
              ? "Your account is set up. A MemberHub Admin needs to activate it before you can see member information."
              : `Your membership is ${currentUser.status.toLowerCase()}. Contact the membership team to restore access.`}
          </p>
          <UserButton />
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full">
        <AppSidebar />
        <main className="flex-1 overflow-auto">
          <div className="container mx-auto p-6">
            {children}
            <DemoMode />
          </div>
        </main>
      </div>
    </SidebarProvider>
  );
}
