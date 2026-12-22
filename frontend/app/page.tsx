import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Audit } from "@/components/landing/audit";
import { Blog } from "@/components/landing/blog";
import { Examples } from "@/components/landing/examples";
import { Faq } from "@/components/landing/faq";
import { FinalCta } from "@/components/landing/final-cta";
import { Footer } from "@/components/landing/footer";
import { Header } from "@/components/landing/header";
import { Hero } from "@/components/landing/hero";
import { SITE } from "@/components/landing/landing-content";
import { Pricing } from "@/components/landing/pricing";
import { Product } from "@/components/landing/product";
import { RevealOnScroll } from "@/components/landing/reveal";
import { Safety } from "@/components/landing/safety";
import { TimelineSection } from "@/components/landing/timeline-section";
import { Value } from "@/components/landing/value";
import { WorksWith } from "@/components/landing/works-with";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"], style: ["normal", "italic"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL;

export const metadata: Metadata = {
  // Absolute URLs (canonical, Open Graph) need the production domain: set NEXT_PUBLIC_SITE_URL.
  ...(SITE_URL ? { metadataBase: new URL(SITE_URL), alternates: { canonical: "/" } } : {}),
  title: SITE.title,
  description: SITE.description,
  openGraph: { type: "website", siteName: SITE.name, title: SITE.title, description: SITE.description },
  twitter: { card: "summary_large_image", title: SITE.title, description: SITE.description },
};

/** Structured data. No `offers`: prices are placeholders and must not be published to search engines. */
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE.name,
  applicationCategory: "BusinessApplication",
  applicationSubCategory: "SEO software",
  operatingSystem: "Web",
  description: SITE.description,
  ...(SITE_URL ? { url: SITE_URL } : {}),
  featureList: [
    "Technical SEO site audit with 72 checks",
    "Google Search Console opportunity detection",
    "AI-drafted titles, meta descriptions and sections",
    "Human approval before any change",
    "Recrawl verification and click measurement",
  ],
};

export default function Home() {
  return (
    <div className={`lp-root ${geist.variable} ${geistMono.variable} min-h-screen bg-lp-bg font-lp-sans text-lp-ink antialiased`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-lp-ink focus:px-4 focus:py-2 focus:text-lp-bg"
      >
        Skip to content
      </a>
      <RevealOnScroll />
      <Header />
      <main id="main">
        <Hero />
        <WorksWith />
        <Value />
        <TimelineSection />
        <Product />
        <Audit />
        <Safety />
        <Examples />
        <Pricing />
        <Blog />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
