import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "UPCI Overcomers Church",
  description: "UPCI Overcomers Church and member portal",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
