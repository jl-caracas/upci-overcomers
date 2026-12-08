import type { Metadata } from "next";
import "./globals.css";
import { PwaProvider } from "./pwa";

export const metadata: Metadata = {
  title: "UPCI Overcomers Church",
  description: "UPCI Overcomers Church and member portal",
  icons: {
    icon: "/overcomers/app-icon-192.png",
    apple: "/overcomers/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <svg className="liquid-filter" aria-hidden="true" focusable="false">
          <defs>
            <filter id="liquid-glass" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="1" seed="1" result="noise" />
              <feGaussianBlur in="noise" stdDeviation="2" result="softNoise" />
              <feDisplacementMap in="SourceGraphic" in2="softNoise" scale="16" xChannelSelector="R" yChannelSelector="B" />
            </filter>
          </defs>
        </svg>
        <PwaProvider>{children}</PwaProvider>
      </body>
    </html>
  );
}
