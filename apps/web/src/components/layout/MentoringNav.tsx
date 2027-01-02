"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  GraduationCap,
  LayoutGrid,
  ListChecks,
  MessageSquare,
  Shuffle,
  UserPlus,
  Users,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isCurrent, navGroups, type NavItem } from "@/app/(app)/mentoring/shell-view";

const ICONS: Record<string, LucideIcon> = {
  students: GraduationCap,
  classes: CalendarDays,
  exams: ClipboardCheck,
  meetings: Video,
  complaints: MessageSquare,
  tasks: ListChecks,
  onboarding: UserPlus,
  allocation: Shuffle,
  staff: UsersRound,
  overview: LayoutGrid,
};

/** True on any Mentoring page, including a student's workspace and the Mentoring work lists on the dashboard route. */
export function isMentoringRoute(pathname?: string | null): boolean {
  return !!pathname && (pathname === "/mentoring" || pathname.startsWith("/mentoring/"));
}

const ITEM =
  "relative flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";
const ACTIVE = "bg-primary-hover text-white font-semibold shadow-sm before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-r-full before:bg-white";
const IDLE = "text-primary-soft hover:bg-primary-hover/50 hover:text-white";

/**
 * The Mentoring group of the app sidebar, in two labelled groups from shell-view: Daily work (the student list, the four work lists and
 * tasks), then the Head's department pages or a Mentor's own hours. What a person may open is decided in shell-view only. The group opens
 * by itself while a Mentoring page is showing.
 */
export function MentoringNav({ hasPermission, bare = false }: { hasPermission: (permission: string) => boolean; bare?: boolean }) {
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const groups = navGroups(hasPermission);
  const onMentoring = isMentoringRoute(pathname);
  const [expanded, setExpanded] = React.useState<boolean>(onMentoring);
  React.useEffect(() => {
    if (onMentoring) setExpanded(true);
  }, [onMentoring]);
  if (groups.length === 0) return null;

  const query = { status: params?.get("status"), card: params?.get("card") };

  const link = (n: NavItem) => {
    const Icon = ICONS[n.section] ?? Users;
    // Off the Mentoring pages nothing here is current: sectionOf treats any path without a section as Classes, which lit Classes on /dashboard.
    const active = onMentoring && isCurrent(n, pathname, query);
    return (
      <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={cn(ITEM, active ? ACTIVE : IDLE)}>
        <Icon className="h-4 w-4 shrink-0 opacity-90" aria-hidden="true" />
        <span className="truncate">{n.label}</span>
      </Link>
    );
  };

  const items = (
    <div id="mentoring-nav-items" className={cn("flex flex-col gap-3", bare ? "" : "mt-1 pl-2")}>
      {groups.map((g) => {
        const headingId = `mentoring-nav-${g.label.toLowerCase().replace(/\s+/g, "-")}`;
        return (
          <div key={g.label} role="group" aria-labelledby={headingId} className="flex flex-col gap-0.5">
            <p id={headingId} className="px-3 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-primary-soft/80">
              {g.label}
            </p>
            {g.items.map(link)}
          </div>
        );
      })}
    </div>
  );

  // Inside a sidebar section, whose own heading opens and closes it, only the links are drawn.
  if (bare) return <div className="flex flex-col" data-testid="mentoring-nav">{items}</div>;

  return (
    <div className="flex flex-col" data-testid="mentoring-nav">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="mentoring-nav-items"
        onClick={() => setExpanded((v) => !v)}
        className={cn(
          "flex w-full items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
          onMentoring ? "bg-primary-hover/40 text-white" : "text-primary-soft hover:bg-primary-hover/50 hover:text-white",
        )}
      >
        <div className="flex items-center gap-3">
          <GraduationCap className="h-5 w-5 opacity-90" aria-hidden="true" />
          <span>Mentoring</span>
        </div>
        {expanded ? <ChevronDown className="h-4 w-4 opacity-75" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 opacity-75" aria-hidden="true" />}
      </button>

      {expanded && items}
    </div>
  );
}
