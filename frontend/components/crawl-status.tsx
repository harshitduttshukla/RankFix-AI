import type { CrawlStatus, PageStatus } from "@/lib/types";
import { Chip, type Tone } from "./ui";

// blue = in progress · green = done · amber = partly done · red = needs a human · rest = settled
const CRAWL_TONE: Record<CrawlStatus, Tone> = {
  PENDING: "blue",
  RUNNING: "blue",
  COMPLETED: "green",
  PARTIAL: "amber",
  FAILED: "red",
  CANCELLED: "rest",
};

const PAGE_TONE: Record<PageStatus, Tone> = {
  ACTIVE: "rest",
  EXCLUDED: "rest",
  REDIRECTED: "rest",
  GONE: "red",
  ERROR: "red",
};

export const CrawlChip = ({ status }: { status: CrawlStatus }) => <Chip tone={CRAWL_TONE[status]}>{status.toLowerCase()}</Chip>;
export const PageStatusChip = ({ status }: { status: PageStatus }) => <Chip tone={PAGE_TONE[status]}>{status.toLowerCase()}</Chip>;

export const pathOf = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
};
