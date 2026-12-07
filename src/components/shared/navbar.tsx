"use client";

import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResyncButton } from "@/components/shared/resync-button";
import { navigateBackOrHome, reloadCurrentPage, shouldShowNavbarBack } from "@/lib/navbar-navigation";

export function Navbar({
  title,
  subtitle,
  actions,
  showResync,
  hideBack = false,
  centerBrand = false,
  showRefreshPage = false,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  showResync?: boolean;
  hideBack?: boolean;
  centerBrand?: boolean;
  showRefreshPage?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const showBack = !hideBack && shouldShowNavbarBack(pathname);

  return (
    <div className={`relative z-10 rounded-2xl border border-white/60 bg-white/85 p-5 backdrop-blur ${centerBrand ? "grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center" : "flex flex-col gap-4 md:flex-row md:items-center md:justify-between"}`}>
      <div className={`flex min-w-0 ${centerBrand ? "items-start" : "flex-1 items-start gap-3"}`}>
        {showBack && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Go back"
            title="Go back"
            className="mt-2 h-9 w-9 shrink-0 rounded-xl p-1.5"
            onClick={() => navigateBackOrHome({
              pathname,
              historyLength: window.history.length,
              back: () => router.back(),
              push: (href) => router.push(href),
              refresh: () => router.refresh(),
              scheduleRefresh: (callback) => window.setTimeout(callback, 50),
            })}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          {!centerBrand && <p className="text-xs uppercase tracking-[0.3em] text-[var(--color-muted)]">LeadBridge</p>}
          <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
          {subtitle && (
            <p className="mt-0.5 text-sm text-[var(--color-muted)]">{subtitle}</p>
          )}
        </div>
      </div>
      {centerBrand && <p className="text-center text-xs font-bold uppercase tracking-[0.3em] text-[var(--color-muted)] md:col-start-2 md:row-start-1">LEADBRIDGE</p>}
      <div className={`flex max-w-full flex-wrap items-center gap-2 ${centerBrand ? "justify-start md:col-start-3 md:row-start-1 md:justify-end" : "justify-end"}`}>
        {showRefreshPage && (
          <Button type="button" variant="secondary" size="sm" className="h-9 rounded-xl px-3" onClick={() => reloadCurrentPage()}>
            <RefreshCw size={15} aria-hidden="true" />
            Refresh Page
          </Button>
        )}
        {showResync && <ResyncButton />}
        {actions}
      </div>
    </div>
  );
}
