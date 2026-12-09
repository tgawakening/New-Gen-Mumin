"use client";

import { useRouter } from "next/navigation";
import { useFamilyNavigationPending } from "./FamilyNavigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

const pageRefreshers = new Set<() => void>();
let pageRefreshTimer: number | null = null;
let lastRefreshAt = 0;
function refreshVisiblePage() {
  if (document.hidden || !navigator.onLine || Date.now() - lastRefreshAt < 5000) return;
  const refresh = pageRefreshers.values().next().value;
  if (!refresh) return;
  lastRefreshAt = Date.now();
  refresh();
}

export function subscribeToPageRefresh(refresh: () => void) {
  pageRefreshers.add(refresh);
  if (pageRefreshTimer === null) {
    pageRefreshTimer = window.setInterval(refreshVisiblePage, 30000 + Math.floor(Math.random() * 5000));
    document.addEventListener("visibilitychange", refreshVisiblePage);
    window.addEventListener("online", refreshVisiblePage);
    window.addEventListener("focus", refreshVisiblePage);
    window.addEventListener("pageshow", refreshVisiblePage);
  }
  return () => {
    pageRefreshers.delete(refresh);
    if (!pageRefreshers.size && pageRefreshTimer !== null) {
      window.clearInterval(pageRefreshTimer);
      pageRefreshTimer = null;
      lastRefreshAt = 0;
      document.removeEventListener("visibilitychange", refreshVisiblePage);
      window.removeEventListener("online", refreshVisiblePage);
      window.removeEventListener("focus", refreshVisiblePage);
      window.removeEventListener("pageshow", refreshVisiblePage);
    }
  };
}

function useClassRefresh(){
  const navigating=useFamilyNavigationPending();
  const router=useRouter();
  const [pending,startTransition]=useTransition();
  const inFlight=useRef(false);
  useEffect(()=>{if(!pending)inFlight.current=false;},[pending]);
  return useCallback(()=>{
    if(navigating||inFlight.current||document.hidden||!navigator.onLine)return;
    inFlight.current=true;
    startTransition(()=>router.refresh());
  },[router,navigating]);
}

export function LiveClassUpdates({ enabled }: { enabled: boolean }) {
  const refresh = useClassRefresh();
  useEffect(() => {
    if (!enabled) return;
    return subscribeToPageRefresh(refresh);
  }, [enabled, refresh]);
  return null;
}

function formatCountdown(milliseconds: number) {
  if (milliseconds <= 0) return "Starting now";

  const totalMinutes = Math.ceil(milliseconds / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function LiveClassCountdown({
  startsAt,
  meetingUrl,
  accessLocked,
  isLive = false,
}: {
  startsAt: string;
  meetingUrl: string | null;
  accessLocked: boolean;
  isLive?: boolean;
}) {
  const refresh = useClassRefresh();
  const targetTime = useMemo(() => new Date(startsAt).getTime(), [startsAt]);
  const [now, setNow] = useState<number | null>(null);
  const millisecondsUntilStart = now === null ? null : targetTime - now;
  // A Zoom webhook is a status signal, not an admission gate. The destination
  // rechecks the family, enrolment, roster and stopped-class state on the server.
  const canJoin = Boolean(meetingUrl) && !accessLocked;

  useEffect(() => {
    const initial = window.setTimeout(() => setNow(Date.now()), 0);
    const interval = window.setInterval(() => setNow(Date.now()), 30000);
    return () => { window.clearTimeout(initial); window.clearInterval(interval); };
  }, []);

  // Teachers may start early, reschedule, or create a class while this page is open.
  const shouldRefresh = !accessLocked;
  useEffect(() => {
    if (!shouldRefresh) return;
    return subscribeToPageRefresh(refresh);
  }, [shouldRefresh, refresh]);

  return (
    <div className={`mt-4 rounded-[20px] border px-4 py-4 shadow-sm ${isLive ? "border-[#f4b85f] bg-[#102544]" : "border-white/10 bg-[#17243a]"}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/65">{isLive ? "Live now" : "Starts in"}</p>
      <p className="mt-1 text-3xl font-semibold text-white">{isLive ? "Class has started on Zoom" : millisecondsUntilStart === null ? "Checking time..." : formatCountdown(millisecondsUntilStart)}</p>
      {canJoin && <p className="mt-3 text-sm text-white/75">Zoom may show a waiting room until the teacher starts or admits you.</p>}
      {canJoin ? (
        <a
          href={meetingUrl!}
          className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#f4b85f] px-5 py-3 sm:w-auto text-sm font-bold text-[#102544] shadow-sm transition hover:bg-[#ffd082] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {isLive ? "Join now" : "Open classroom"}
        </a>
      ) : (
        <p className="mt-3 text-sm text-white/75">
          {accessLocked ? "Classroom access is currently locked. Please check your enrolment status." : "The teacher has not added a classroom link yet. This page will update when it is ready."}
        </p>
      )}
    </div>
  );
}
