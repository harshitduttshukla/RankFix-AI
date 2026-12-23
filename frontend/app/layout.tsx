import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";

// Geist (variable, 100–900, with italic) is the text font for the landing page and the app, so it is preloaded.
// Its variable weight axis lets headings use in-between weights (e.g. 480). Geist Mono is the small-label / data font.
const geist = Geist({ variable: "--font-geist", subsets: ["latin"], style: ["normal", "italic"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "RankFix AI",
  description: "Improve existing blog pages using Google Search Console evidence",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f6f7" },
    { media: "(prefers-color-scheme: dark)", color: "#09090a" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: next-themes sets the theme class before React loads, and browser extensions
    // (e.g. one that adds data-autoplaced-extension) add attributes here; neither is a real mismatch.
    <html lang="en" className={`${geist.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
