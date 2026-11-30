import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { DemoModeProvider } from "@/components/demo-mode-context";

export const metadata: Metadata = {
  title: "Social.ai | AI-Powered Social Media Management & Automation Platform",
  description:
    "Plan, generate, schedule, publish, and analyze social media content across Instagram, Facebook, LinkedIn, X, and Pinterest with an intelligent AI workspace.",
  keywords: [
    "social media management",
    "AI content generator",
    "social media automation",
    "post scheduler",
    "brand kit",
    "analytics",
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased bg-background text-foreground font-sans selection:bg-primary/20 selection:text-primary">
        <ThemeProvider>
          <DemoModeProvider>{children}</DemoModeProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
