"use client";
import { TeacherLiveRewardBadge } from "./TeacherLiveClassProvider";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FileText,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  NotebookPen,
  PenTool,
  PieChart,
  UserRound,
  Video,
} from "lucide-react";
import { clearNavActivity, NavActivityBadge } from "@/components/dashboard/NavActivityLink";
import type { NavActivity } from "@/lib/notifications/navigation";
import { teacherEvaluationPath } from "@/lib/term-evaluations/questionnaire";

function TeacherNavIcon({ icon, className = "h-4 w-4" }: { icon?: string; className?: string }) {
  switch (icon) {
    case "classes":
      return <GraduationCap className={className} />;
    case "video":
      return <Video className={className} />;
    case "check":
      return <CheckCircle2 className={className} />;
    case "builder":
      return <PenTool className={className} />;
    case "folder":
      return <FolderOpen className={className} />;
    case "quiz":
      return <ClipboardList className={className} />;
    case "lesson":
      return <BookOpen className={className} />;
    case "journal":
      return <NotebookPen className={className} />;
    case "reports":
      return <PieChart className={className} />;
    case "calendar":
      return <CalendarDays className={className} />;
    case "profile":
      return <UserRound className={className} />;
    case "home":
      return <LayoutDashboard className={className} />;
    default:
      return <FileText className={className} />;
  }
}

export function TeacherNavLinkClient({
  href,
  label,
  icon,
  variant = "sidebar",
  activity,
}: {
  href: string;
  label: string;
  icon?: string;
  variant?: "sidebar" | "mobileTab";
  activity?: NavActivity;
}) {
  const pathname = usePathname();
  const evaluationAttention = href === teacherEvaluationPath && Boolean(activity?.persistent && activity.count);
  const isActive = pathname === href || (href !== "/teacher" && pathname.startsWith(`${href}/`)) || (href === "/teacher/recognition" && ["/teacher/house-points", "/teacher/parent-recognition"].includes(pathname));

  if (variant === "mobileTab") {
    return (
      <Link
        href={href}
        title={activity?.tooltip ?? label}
        onClick={() => activity?.ids.length && clearNavActivity(activity.ids)}
        aria-current={isActive ? "page" : undefined}
        className={`relative flex min-h-16 w-full sm:w-[11.5rem] shrink-0 snap-start items-center gap-2 rounded-2xl px-3 py-3 text-sm font-semibold shadow-sm transition ${
          evaluationAttention
            ? isActive ? "bg-white text-[#22304a] ring-2 ring-red-400" : "bg-red-700/70 text-white ring-2 ring-red-400 hover:bg-red-700"
            : isActive
              ? "bg-white text-[#22304a] ring-1 ring-white/40"
              : "bg-white/10 text-white/90 hover:bg-white/16"
        }`}
      >
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${isActive ? "bg-[#fff0db] text-[#c27a2c]" : "bg-white/12 text-[#ffd79b]"}`}>
          <TeacherNavIcon icon={icon} />
        </span>
        <span className="min-w-0 whitespace-normal break-words text-left leading-5">{label}</span>
        {href === "/teacher/recognition" ? <TeacherLiveRewardBadge fallback={<NavActivityBadge activity={activity} active={isActive} />} /> : <NavActivityBadge activity={activity} active={isActive} />}
      </Link>
    );
  }

  return (
    <Link
      href={href}
      title={activity?.tooltip ?? label}
      onClick={() => activity?.ids.length && clearNavActivity(activity.ids)}
      aria-current={isActive ? "page" : undefined}
      className={`group/nav relative flex items-center justify-center gap-3 rounded-2xl px-2 py-3 text-sm font-medium transition xl:justify-start xl:px-4 ${
        evaluationAttention
          ? isActive ? "bg-white text-[#22304a] ring-2 ring-red-400" : "bg-red-700/70 text-white ring-2 ring-red-400 hover:bg-red-700"
          : isActive
            ? "bg-white text-[#22304a] shadow-[0_10px_30px_rgba(0,0,0,0.18)] ring-1 ring-white/40"
            : "bg-white/8 text-white/90 hover:bg-white/12"
      }`}
    >
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${isActive ? "bg-[#fff0db] text-[#c27a2c]" : "bg-white/12 text-[#ffd79b]"}`}>
        <TeacherNavIcon icon={icon} />
      </span>
      <span className="hidden xl:inline">{label}</span>
      {href === "/teacher/recognition" ? <TeacherLiveRewardBadge fallback={<NavActivityBadge activity={activity} active={isActive} />} /> : <NavActivityBadge activity={activity} active={isActive} />}
      <span className="pointer-events-none absolute left-[calc(100%+0.5rem)] top-1/2 z-40 hidden -translate-y-1/2 whitespace-nowrap rounded-xl bg-[#22304a] px-3 py-2 text-xs font-semibold text-white opacity-0 shadow-xl transition group-hover/nav:block group-hover/nav:opacity-100 xl:hidden">
        {label}
      </span>
    </Link>
  );
}
