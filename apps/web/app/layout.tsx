import { GeistMono } from "geist/font/mono";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import "./site.css";

// The optical size gives large titles and numbers their tighter display shapes.
const inter = Inter({ subsets: ["latin"], axes: ["opsz"], variable: "--font-inter" });

const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const title = "AgentWeave: build and run AI agents in TypeScript";
const description =
  "An open-source platform for AI agents, built on the Vercel AI SDK. Watch every step live, keep a full history, and recover from crashes.";

export const metadata: Metadata = {
  metadataBase: new URL(host ? `https://${host}` : "http://localhost:3002"),
  title,
  description,
  openGraph: { title, description, url: "/", type: "website", siteName: "AgentWeave" },
  twitter: { card: "summary_large_image", title, description },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${GeistMono.variable} motion-safe:scroll-smooth`}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
