import type { Metadata, Viewport } from "next";
import { Gabarito } from "next/font/google";
import "./globals.css";

const font = Gabarito({ subsets: ["latin", "latin-ext"], display: "swap", variable: "--font" }); // latin-ext holds the ₹ sign

export const metadata: Metadata = {
  title: "IntelloByte Office",
  description: "Expenses, accounts and internship letters",
  robots: { index: false },
};

export const viewport: Viewport = { themeColor: "#fbf3e4", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={font.variable}>
      <body>{children}</body>
    </html>
  );
}
