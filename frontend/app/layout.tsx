import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { LanguageProvider } from "@/components/LanguageProvider";
import { MessagingProvider } from "@/components/MessagingProvider";
import { MkulimaChat } from "@/components/mkulima/MkulimaChat";
import "./globals.css";
import "./duducare.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Duducare | Your farm companion",
    template: "%s | Duducare",
  },
  description:
    "Crop health, planting advice, farm chat and observations. An agricultural demo with local simulated evidence.",
  applicationName: "Duducare",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Duducare" },
  // Tab and home-screen icons come from app/favicon.ico, app/icon.png and app/apple-icon.png.
};

export const viewport: Viewport = {
  themeColor: "#17462f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      style={{ colorScheme: "light" }}
    >
      <body className="min-h-full flex flex-col">
        <LanguageProvider><MessagingProvider>{children}</MessagingProvider><Suspense fallback={null}><MkulimaChat /></Suspense></LanguageProvider>
      </body>
    </html>
  );
}
