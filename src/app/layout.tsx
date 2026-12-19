import type { Metadata } from "next";
import { IBM_Plex_Mono, Oswald, Public_Sans, Share_Tech_Mono } from "next/font/google";
import "./globals.css";

// Tall condensed poster type for headings and big numbers; weights 300–700 (light numbers, bold titles).
const oswald = Oswald({ variable: "--font-oswald", subsets: ["latin"], weight: ["300", "400", "500", "600", "700"] });
// Robotic readout on the bin camera when a throw is logged
const robot = Share_Tech_Mono({ variable: "--font-share-tech", subsets: ["latin"], weight: "400" });
const publicSans = Public_Sans({ variable: "--font-public", subsets: ["latin"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Zero-Waste Kitchen",
  description: "Log kitchen waste with a camera, order only what you use, and prove it with a public badge.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${oswald.variable} ${robot.variable} ${publicSans.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
