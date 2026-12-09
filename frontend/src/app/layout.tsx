import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ampora — Campus Energy Intelligence",
  description:
    "High-contrast smart-grid and electric telemetry interface for campus energy monitoring, holographic building exploration, ML load disaggregation, and solar-aware scheduling.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="dark">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-light-background dark:bg-dark-background text-light-on-background dark:text-dark-on-background font-body antialiased selection:bg-electric-cyan selection:text-slate-navy">
        {children}
      </body>
    </html>
  );
}
