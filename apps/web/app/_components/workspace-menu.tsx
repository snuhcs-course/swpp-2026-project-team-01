"use client";

import { InboxIcon, LayoutDashboardIcon, LogOutIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { resetAnalytics } from "@/app/_components/analytics";
import { HostSettingsDialog } from "@/app/_components/host-settings-dialog";
import { Button } from "@/components/ui/button";
import { readHostRequests } from "@/lib/chat/host-requests";
import { badgeText, pendingDecisionCount, pendingDecisionLabel, REQUESTS_CHANGED_EVENT } from "@/lib/chat/pending-decisions";

function HeaderAction({ children, label }: { readonly children: ReactNode; readonly label: string }) {
  return <span className="group relative inline-flex">
    {children}
    <span aria-hidden="true" className="pointer-events-none absolute top-full left-1/2 z-50 mt-1 -translate-x-1/2 rounded-md bg-foreground px-2 py-1 text-xs whitespace-nowrap text-background opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">{label}</span>
  </span>;
}

// Two host destinations and two utilities fit in the header. The current
// destination is omitted; settings keeps its three sections in one dialog.
export function WorkspaceMenu({
  onSelectDashboard,
  onSelectRequests,
}: {
  readonly onSelectDashboard?: () => void;
  readonly onSelectRequests?: () => void;
}) {
  const signOutRef = useRef<HTMLFormElement>(null);
  const pending = usePendingDecisions(onSelectRequests !== undefined);

  return <nav aria-label="Workspace" className="flex items-center gap-1">
    {onSelectDashboard ? <HeaderAction label="Dashboard"><Button aria-label="Dashboard" onClick={onSelectDashboard} size="icon" title="Dashboard" type="button" variant="ghost"><LayoutDashboardIcon aria-hidden className="size-5" /></Button></HeaderAction> : null}
    {onSelectRequests ? <HeaderAction label="Requests"><Button aria-label={pending.count > 0 ? `Requests, ${pendingDecisionLabel(pending.count)}` : "Requests"} className="relative" onClick={onSelectRequests} size="icon" title="Requests" type="button" variant="ghost"><InboxIcon aria-hidden className="size-5" /><PendingBadge className="absolute -top-0.5 -right-0.5" count={pending.count} /></Button></HeaderAction> : null}
    <HeaderAction label="Settings"><HostSettingsDialog /></HeaderAction>
    <HeaderAction label="Sign out"><Button aria-label="Sign out" onClick={() => { resetAnalytics(); signOutRef.current?.requestSubmit(); }} size="icon" title="Sign out" type="button" variant="ghost"><LogOutIcon aria-hidden className="size-5" /></Button></HeaderAction>
    <form action="/auth/sign-out" hidden method="post" ref={signOutRef} />
  </nav>;
}

/** The round red count; nothing when no request needs a decision. */
export function PendingBadge({ className = "", count }: { readonly className?: string; readonly count: number }) {
  if (count <= 0) return null;
  return (
    <span aria-hidden className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#c62828] px-1 text-[11px] leading-none font-semibold text-white ${className}`} data-slot="pending-badge">
      {badgeText(count)}
    </span>
  );
}

// The host's received requests that need a decision. A failed read keeps the
// last count; the next focus, menu opening or request change reads again.
function usePendingDecisions(enabled: boolean) {
  const [count, setCount] = useState(0);
  const controller = useRef<AbortController | null>(null);

  const reload = useCallback(() => {
    if (!enabled) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    readHostRequests(current.signal)
      .then((items) => {
        if (!current.signal.aborted) setCount(pendingDecisionCount(items));
      })
      .catch(() => {});
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    window.addEventListener("focus", reload);
    window.addEventListener(REQUESTS_CHANGED_EVENT, reload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.current?.abort();
      window.removeEventListener("focus", reload);
      window.removeEventListener(REQUESTS_CHANGED_EVENT, reload);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, reload]);

  return { count, reload };
}
