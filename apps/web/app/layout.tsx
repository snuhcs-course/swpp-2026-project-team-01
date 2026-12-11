import type { Metadata } from "next";
import { Geist, Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { analyticsConfig } from "@/lib/analytics";
import { Analytics } from "./_components/analytics";
import { KakaoTalkEscape } from "./_components/kakaotalk-escape";
import "./globals.css";

const title = "Find Me a Time";
const description = "An AI scheduling agent for external one-to-one meetings.";

function resolveMetadataBase() {
  const configuredUrl =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.VERCEL_PROJECT_PRODUCTION_URL ??
    process.env.VERCEL_URL;

  if (!configuredUrl) {
    return new URL("http://localhost:3000");
  }

  return new URL(configuredUrl.startsWith("http") ? configuredUrl : `https://${configuredUrl}`);
}

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta-sans",
});

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title,
  description,
  applicationName: title,
  icons: {
    icon: [{ url: "/thyme/blue-128.png", sizes: "128x128", type: "image/png" }],
    shortcut: ["/thyme/blue-128.png"],
    apple: [{ url: "/thyme/blue-128.png", sizes: "128x128", type: "image/png" }],
  },
  openGraph: {
    title,
    description,
    siteName: title,
    type: "website",
  },
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  // Production with POSTHOG_PROJECT_KEY only (web-analytics D3); next.config.ts
  // adds the /ingest rewrite on the same condition.
  const analytics = analyticsConfig();

  return (
    <html className={`${geistSans.variable} ${geistMono.variable} ${plusJakartaSans.variable}`} lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <TooltipProvider>{children}</TooltipProvider>
        <KakaoTalkEscape />
        {analytics ? <Analytics config={analytics} /> : null}
      </body>
    </html>
  );
}
