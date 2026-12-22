"use client";

import Link from "next/link";
import { Card, ErrorText } from "@/components/ui";
import { useCurrentProject, useWebsites } from "@/hooks/use-projects";

export default function AuditIndexPage() {
  const { current } = useCurrentProject();
  const websites = useWebsites(current?.id);
  return (
    <div className="space-y-6">
      <div>
        <h1>Site Audit</h1>
        <p className="mt-1 text-[13.4px] text-ink2">Crawl a website and find the technical SEO problems on it: broken pages, duplicate titles, slow pages and more.</p>
      </div>
      <ErrorText error={websites.error} />
      <Card title="Choose a website">
        {websites.isLoading && <p className="text-[13px] text-ink3">Loading…</p>}
        {websites.data?.length === 0 && (
          <p className="text-[13px] text-ink2">
            No websites in this project yet. Add one from the <Link href="/dashboard">dashboard</Link>.
          </p>
        )}
        <ul className="divide-y divide-line2">
          {websites.data?.map((w) => (
            <li key={w.id}>
              <Link href={`/audit/${w.id}`} className="flex items-center justify-between py-2.5 text-[13.4px] no-underline hover:bg-hover">
                <span className="font-mono text-ink">{w.baseUrl}</span>
                <span className="text-ink underline decoration-line underline-offset-2">Open audit →</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
