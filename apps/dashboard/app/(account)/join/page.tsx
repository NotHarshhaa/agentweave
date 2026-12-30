import type { Metadata } from "next";
import { JoinForm } from "@/components/join-form";

export const metadata: Metadata = { title: "Join", referrer: "no-referrer" };

export default function JoinPage() {
  return <JoinForm />;
}
