// app/layout.tsx

import type { Metadata, Viewport } from "next";
import { Archivo, Inter } from "next/font/google";
import { SiteNav } from "@/components/site-nav";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-archivo",
  weight: ["600", "700", "800"],
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Clean Republiq Auto Wash",
  description:
    "Car wash and detailing in Nairobi. Scan, pay with M-Pesa, drive away with a receipt.",
};

export const viewport: Viewport = {
  themeColor: "#0A1B24",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${archivo.variable} ${inter.variable}`}>
      {/* Column layout so a page can claim the remaining height with
          flex-1 instead of min-h-screen, which would overflow by the
          height of the sticky navbar. */}
      <body className="flex min-h-screen flex-col bg-foam">
        <SiteNav />
        {children}
      </body>
    </html>
  );
}