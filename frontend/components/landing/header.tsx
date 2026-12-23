"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BLOG, HERO, NAV, SITE } from "./landing-content";
import { Wordmark } from "./logo";
import { ThemeToggle } from "../theme-toggle";

const link = "rounded-md px-3 py-2 text-[14.5px] font-[450] tracking-[-0.015em] text-lp-ink2 no-underline transition-colors hover:text-lp-ink";

export function Header() {
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);
  const nav = [...NAV, ...(BLOG.posts.length ? [{ href: BLOG.allPosts.href, label: "Blog" }] : [])];

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header
      className={`sticky top-0 z-40 border-b transition-colors duration-300 ${
        solid || open ? "border-lp-line bg-lp-bg/90 backdrop-blur-md" : "border-transparent bg-transparent"
      }`}
    >
      <div className="lp-wrap flex h-16 items-center gap-6 md:h-[76px]">
        <Link href="/" className="no-underline" aria-label={`${SITE.name} home`}>
          <Wordmark size="lg" accent="text-brand" />
        </Link>
        <nav aria-label="Main" className="mx-auto hidden md:block">
          <ul className="flex items-center gap-1">
            {nav.map((n) => (
              <li key={n.href}>
                <a href={n.href} className={link}>{n.label}</a>
              </li>
            ))}
            <li>
              <a href={SITE.docsUrl} target="_blank" rel="noopener noreferrer" className={link}>
                Docs <span aria-hidden="true">↗</span>
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </nav>
        <ThemeToggle className="ml-auto text-lp-ink2 transition-colors hover:bg-lp-raised hover:text-lp-ink md:ml-0" />
        <Link href="/login" className={`${link} hidden md:inline-flex`}>
          Sign in
        </Link>
        <Link
          href={HERO.cta.href}
          className="hidden h-9 items-center rounded-full bg-brand-btn px-4 text-[14px] font-[560] tracking-[-0.015em] text-on-brand no-underline transition-[filter] hover:brightness-110 md:inline-flex"
        >
          {HERO.cta.label}
        </Link>
        <button
          type="button"
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-lp-ink md:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            {open ? (
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            ) : (
              <path d="M4 8h16M4 16h16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            )}
          </svg>
        </button>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Main" className="lp-wrap border-t border-lp-line pb-6 pt-2 md:hidden">
          <ul className="flex flex-col">
            {nav.map((n) => (
              <li key={n.href}>
                <a href={n.href} onClick={() => setOpen(false)} className="block border-b border-lp-line2 py-3.5 text-[18px] font-[500] tracking-[-0.025em] text-lp-ink no-underline">
                  {n.label}
                </a>
              </li>
            ))}
            <li>
              <a href={SITE.docsUrl} target="_blank" rel="noopener noreferrer" className="block border-b border-lp-line2 py-3.5 text-[18px] font-[500] tracking-[-0.025em] text-lp-ink no-underline">
                Docs <span aria-hidden="true">↗</span>
              </a>
            </li>
            <li>
              <Link href="/login" className="block border-b border-lp-line2 py-3.5 text-[18px] font-[500] tracking-[-0.025em] text-lp-ink no-underline">
                Sign in
              </Link>
            </li>
            <li className="pt-5">
              <Link href={HERO.cta.href} className="flex h-12 items-center justify-center rounded-full bg-brand-btn text-[16px] font-[560] text-on-brand no-underline">
                {HERO.cta.label}
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
