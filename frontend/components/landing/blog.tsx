import Link from "next/link";
import { BLOG } from "./landing-content";
import { ArrowLink, Container, Heading, MonoLabel, Section } from "./primitives";

/** Renders nothing until BLOG.posts has real entries. */
export function Blog() {
  if (!BLOG.posts.length) return null;
  return (
    <Section labelledBy="blog-title">
      <Container className="py-24 sm:py-28">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <Heading id="blog-title">{BLOG.title}</Heading>
          <ArrowLink href={BLOG.allPosts.href}>{BLOG.allPosts.label}</ArrowLink>
        </div>
        <ul className="mt-12 grid gap-px overflow-hidden rounded-xl border border-lp-line bg-lp-line md:grid-cols-3">
          {BLOG.posts.slice(0, 3).map((p) => (
            <li key={p.href} className="bg-lp-bg">
              <Link href={p.href} className="group block h-full p-6 no-underline transition-colors hover:bg-lp-panel">
                <MonoLabel>{p.date}</MonoLabel>
                <h3 className="mt-4 text-[18px] font-[420] leading-snug tracking-[-0.02em] text-lp-ink">{p.title}</h3>
                <span aria-hidden="true" className="mt-6 inline-block text-lp-ink3 transition-transform group-hover:translate-x-0.5">↗</span>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  );
}
