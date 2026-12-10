"use client";

import React, { useState } from "react";
import { useTheme } from "@/lib/ThemeContext";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  Database,
  FileCheck2,
  GitBranch,
  Home,
  Menu,
  Moon,
  Sun,
  Presentation,
  FlaskConical,
  Upload,
  X,
} from "lucide-react";

const SIDEBAR_LINKS = [
  { href: "/", label: "Overview", icon: Home },
  { href: "/upload/bridges", label: "Bridge Table Upload", icon: Upload },
  { href: "/case-study", label: "Case-Study Bridge", icon: GitBranch },
  { href: "/demo", label: "Guided Demo", icon: Presentation },
  { href: "/lab", label: "Live Research Lab", icon: FlaskConical },
  { href: "/results", label: "Results & Figures", icon: Activity },
  { href: "/methodology", label: "Methodology", icon: BookOpen },
  { href: "/datasets", label: "Datasets & Limits", icon: Database },
  { href: "/docs", label: "Docs & CLI", icon: FileCheck2 },
] as const;

function isRouteActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function TopoAEShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-background text-foreground font-sans print:bg-white print:text-black">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-orange-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      {/* Unified Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white print:static">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600">
            <svg
              viewBox="0 0 48 28"
              className="h-7 w-11 shrink-0 text-slate-900"
              aria-hidden="true"
            >
              <path
                d="M2 23 H46 M10 23 V6 M38 23 V6 M10 6 Q24 20 38 6 M15 11 V23 M20 14 V23 M24 15 V23 M28 14 V23 M33 11 V23"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                TopoAE: Bridge Health Monitoring
              </span>
              <span className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                Research prototype
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                SYNTHETIC
              </span>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                REAL_PA_NBI
              </span>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                ASSUMED
              </span>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                CALIBRATED
              </span>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                EXTRAPOLATED
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 print:hidden"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileNavOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden print:hidden"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile provenance legend */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-4 py-2 sm:hidden">
          <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
            SYNTHETIC
          </span>
          <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
            REAL_PA_NBI
          </span>
          <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
            ASSUMED
          </span>
          <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
            CALIBRATED
          </span>
          <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
            EXTRAPOLATED
          </span>
        </div>

        {mobileNavOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-slate-200 bg-white px-4 py-2 lg:hidden print:hidden"
          >
            <ul className="space-y-1">
              {SIDEBAR_LINKS.map((item) => {
                const Icon = item.icon;
                const active = isRouteActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileNavOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium ${
                        active
                          ? "bg-orange-600 text-white"
                          : "text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </header>

      <div className="mx-auto flex max-w-7xl flex-col lg:flex-row">
        {/* Desktop Left Sidebar */}
        <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-white p-3 lg:block print:hidden">
          <nav aria-label="Primary navigation" className="sticky top-20">
            <ul className="space-y-1">
              {SIDEBAR_LINKS.map((item) => {
                const Icon = item.icon;
                const active = isRouteActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                        active
                          ? "bg-orange-600 text-white"
                          : "text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>

        <main id="main-content" className="min-w-0 flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
