import type { Metadata } from "next";
import { JoinForm } from "@/components/public/join-form";

export const metadata: Metadata = {
  title: "Become a member",
};

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ embed?: string | string[] }> }) {
  const { embed } = await searchParams;
  return <JoinForm embed={embed === "1"} />;
}
