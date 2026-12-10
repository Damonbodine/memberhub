import { RenewForm } from "@/components/public/renew-form";

export default async function RenewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <RenewForm token={token} />;
}
