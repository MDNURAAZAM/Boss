import type { Metadata, Viewport } from "next";
import { Caveat, Geist_Mono, Lora, Merriweather, Nunito, Open_Sans, Roboto_Slab } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

// Open Sans (variable font): body text uses its Regular (400) weight; headings and bold keep real bold glyphs.
const sans = Open_Sans({ variable: "--font-sans", subsets: ["latin"], display: "swap" });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Fonts offered in the note toolbar (see src/lib/text-styles.ts). Not preloaded:
// the browser only downloads one when a note actually uses it.
const lora = Lora({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-lora" });
const merriweather = Merriweather({ subsets: ["latin"], display: "swap", preload: false, weight: ["400", "700"], variable: "--font-merriweather" });
const robotoSlab = Roboto_Slab({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-roboto-slab" });
const nunito = Nunito({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-nunito" });
const caveat = Caveat({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-caveat" });
const noteFonts = [lora, merriweather, robotoSlab, nunito, caveat].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: { default: "Learning Notes", template: "%s · Learning Notes" },
  description: "A personal knowledge base for learning notes.",
  applicationName: "Learning Notes",
  appleWebApp: { capable: true, title: "Notes", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable} ${noteFonts} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
