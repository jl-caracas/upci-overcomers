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
      <body><PwaProvider>{children}</PwaProvider></body>
    </html>
  );
}
