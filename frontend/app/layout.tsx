import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/lib/ThemeContext";
import { AuthProvider } from "@/lib/AuthContext";
import { LanguageProvider } from "@/lib/LanguageContext";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: {
    default: "TopoAE | Bridge Health Monitoring & Deterioration Research Framework",
    template: "%s | TopoAE",
  },
  description:
    "Staged Python research pipeline combining vibration topological data analysis (synthetic beam / Z24), real Pennsylvania NBI fleet modeling (2011–2025), and AASHTO/Markov structural capacity forecasting.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark h-full antialiased ${inter.variable}`} suppressHydrationWarning>
      <head>
        <script
          // apply the saved theme before first paint so light-mode users do not see a dark flash
          dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("template_theme");if(t==="light"){document.documentElement.classList.remove("dark");document.documentElement.classList.add("light")}}catch(e){}` }}
        />
      </head>
      <body className={`min-h-full flex flex-col font-sans ${inter.className} bg-background text-foreground transition-colors duration-200 selection:bg-[#FF5500] selection:text-white`}>
        <ThemeProvider>
          <AuthProvider>
            <LanguageProvider>
              {children}
            </LanguageProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
