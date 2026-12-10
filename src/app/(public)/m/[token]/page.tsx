import { MemberPortal } from "@/components/public/member-portal";

export default async function MemberPortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <MemberPortal token={token} />;
}
