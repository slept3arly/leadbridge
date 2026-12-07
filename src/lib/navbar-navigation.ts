export function shouldShowNavbarBack(pathname: string): boolean {
  return pathname.startsWith("/sales/") || pathname.startsWith("/admin/");
}

export function getNavbarFallbackPath(pathname: string): "/sales" | "/admin" {
  return pathname.startsWith("/admin") ? "/admin" : "/sales";
}

export function reloadCurrentPage(reload: () => void = () => window.location.reload()): void {
  reload();
}

export function navigateBackOrHome({
  pathname,
  historyLength,
  back,
  push,
  refresh,
  scheduleRefresh,
}: {
  pathname: string;
  historyLength: number;
  back: () => void;
  push: (href: "/sales" | "/admin") => void;
  refresh: () => void;
  scheduleRefresh: (callback: () => void) => void;
}): "back" | "home" {
  if (historyLength > 1) {
    back();
    scheduleRefresh(refresh);
    return "back";
  }

  push(getNavbarFallbackPath(pathname));
  refresh();
  return "home";
}
