import type { Metadata } from "next";
import { FreeAuditReportView } from "@/components/free-audit-report";

export const metadata: Metadata = {
  title: "Free SEO check · RankFix AI",
  description: "One-page SEO report: score, every failed check with its fix, speed scores and a phone screenshot.",
  // Reports are per-visitor results, not content for search engines.
  robots: { index: false, follow: false },
};

export default async function FreeAuditPage(props: PageProps<"/free-audit/[id]">) {
  const { id } = await props.params;
  return <FreeAuditReportView id={id} />;
}
