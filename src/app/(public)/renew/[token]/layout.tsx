import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Renew your membership",
  // The URL holds a private link: keep it out of search results and Referer headers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function RenewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
