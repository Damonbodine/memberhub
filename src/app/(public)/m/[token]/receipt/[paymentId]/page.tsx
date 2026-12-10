import { PortalReceipt } from "@/components/public/portal-receipt";

export default async function PortalReceiptPage({
  params,
}: {
  params: Promise<{ token: string; paymentId: string }>;
}) {
  const { token, paymentId } = await params;
  return <PortalReceipt token={token} paymentId={paymentId} />;
}
