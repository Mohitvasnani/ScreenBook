import type { Metadata } from "next";
import { Archivo, Inter, JetBrains_Mono } from "next/font/google";
import { AuthProvider } from "@/components/AuthProvider";
import { ModeBanner } from "@/components/ModeBanner";
import { MockProvider } from "@/components/MockProvider";
import { SiteHeader } from "@/components/SiteHeader";
import { WakeNotice } from "@/components/WakeNotice";
import "@/css/globals.css";
import { SiteFooter } from "@/components/SiteFooter";

// Self-hosted at build time, so no render-blocking request to Google and no flash of fallback
// type. Each .variable is a class defining the CSS variable tokens.css reads, so all three go on
// <html>.
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "600"],
});

export const metadata: Metadata = {
  // Open Graph image URLs must be absolute. Without metadataBase, Next resolves them against
  // localhost and the card breaks wherever it is shared. The env var lets a preview deploy
  // advertise itself.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://screenbook.vercel.app",
  ),
  title: "ScreenBook",
  description: "Cinema seat booking: two people claim the same seat, exactly one wins.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${archivo.variable} ${inter.variable} ${jetbrains.variable}`}
    >
      <body>
        <MockProvider>
          {/* Inside MockProvider, so nothing that fetches mounts before the worker is
             intercepting. Wraps the header too, which needs to know who is signed in. */}
          <AuthProvider>
            {/* Above the sticky header, so it scrolls away instead of permanently taking space
               on a 375px screen. */}
            <ModeBanner />
            <WakeNotice />
            <SiteHeader />
            <main>{children}</main>
            <SiteFooter />
          </AuthProvider>
        </MockProvider>
      </body>
    </html>
  );
}