import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FirstReply · speed-to-lead inbox for car dealers",
  description: "A demo inbox that answers every dealership lead in seconds, matched to inventory, with guardrails. Built by Mustafa Tiritoglu.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
