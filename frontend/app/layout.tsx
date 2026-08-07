import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";
import Providers from "./providers";
import { Toaster } from "sonner";
import { themeConfig, generateCSSVariables } from "@/theme.config";
import { GoogleAnalytics } from '@next/third-parties/google';
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SMTP INFRA",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cssVariables = generateCSSVariables(themeConfig);
  const googleAnalyticsId = process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID;
  const enableVercelAnalytics =
    process.env.NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS === "true";
  const enableSpeedInsights =
    process.env.NEXT_PUBLIC_ENABLE_VERCEL_SPEED_INSIGHTS === "true";

  return (
    <ClerkProvider>
      <html lang="en" style={cssVariables}>
        <body
          className={`${geistSans.variable} ${geistMono.variable} antialiased`}
        >
          <Providers>{children}</Providers>
          {enableVercelAnalytics ? <Analytics /> : null}
          {enableSpeedInsights ? <SpeedInsights /> : null}
          {googleAnalyticsId ? <GoogleAnalytics gaId={googleAnalyticsId} /> : null}
          <Toaster
            theme="light"
            position="bottom-right"
            richColors
            toastOptions={{ style: { borderRadius: 12 } }}
          />
        </body>
      </html>
    </ClerkProvider>
  );
}
