import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Your membership",
  // The URL holds a private link: keep it out of search results and Referer headers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function MemberPortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
