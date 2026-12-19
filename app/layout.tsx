import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HaqSathi AI",
  description: "Scholarships and government schemes, made easier to find.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
