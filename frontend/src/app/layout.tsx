import type { Metadata, Viewport } from "next";
import { Manrope, Outfit } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

// Manrope: calm, legible UI face with real tabular figures. Outfit: geometric display face for oversized numerals.
const ui = Manrope({ variable: "--font-ui", subsets: ["latin"] });
const display = Outfit({ variable: "--font-display-face", subsets: ["latin"], weight: ["200", "300", "400", "500", "600"] });

export const metadata: Metadata = {
  title: { default: "NutriLoop", template: "%s · NutriLoop" },
  description: "Nutrition that adapts to you.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#efefec" },
    { media: "(prefers-color-scheme: dark)", color: "#141413" },
  ],
};

// Applies the saved appearance before paint (no flash of the wrong theme).
const themeBoot = `(function(){try{var p=JSON.parse(localStorage.getItem('nl.theme')||'{}');var m=p.mode||'system';var d=m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.dataset.theme=d?'dark':'light';r.dataset.accent=p.accent||'saffron';r.dataset.density=p.density||'comfortable';}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${display.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
