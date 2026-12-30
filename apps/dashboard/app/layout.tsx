import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "@agentweave/ui/components/sidebar";
import { Toaster } from "@agentweave/ui/components/sonner";
import { TooltipProvider } from "@agentweave/ui/components/tooltip";
import "@agentweave/ui/globals.css";

export const metadata: Metadata = {
  title: { default: "AgentWeave", template: "%s · AgentWeave" },
  description: "Start, watch and review your AI agents",
};

// Every page shows what the API says right now.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <TooltipProvider>
            <SidebarProvider>
              <AppSidebar />
              <SidebarInset className="h-svh min-w-0 overflow-hidden">{children}</SidebarInset>
            </SidebarProvider>
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
