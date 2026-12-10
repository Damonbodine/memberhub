// Pages members and the public use without signing in: /join, /renew/<token>, /m/<token>.
export const dynamic = "force-dynamic";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-background">{children}</div>;
}
