"use client";
import * as React from "react";
import { roleLabel } from './TopHeader';
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { LayoutDashboard, LogOut, ChevronDown, ChevronRight } from "lucide-react";
import { logout } from "@/lib/api/auth";
import { usePermissions } from "@/components/providers/AuthProvider";
import {
  defaultCollapsedSections,
  getNavSections,
  isLinkActive,
  isNavItemActive,
  seesMentoringWork,
  type NavLink,
  type NavSection,
  type NavSectionKey,
} from "./sidebar-navigation";
import { MentoringNav } from "./MentoringNav";
import { showError } from '@/lib/errors/notify';

/** Where each person's open and closed sections are remembered, on this browser only. */
const COLLAPSED_KEY = "elscore.sidebar.collapsed";

function readStoredCollapsed(): NavSectionKey[] | null {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((k): k is NavSectionKey => typeof k === "string") : null;
  } catch {
    return null;
  }
}

function isSectionCurrent(section: NavSection, pathname: string, view?: string | null): boolean {
  if (section.key === "mentoring" && (pathname === "/mentoring" || pathname.startsWith("/mentoring/"))) return true;
  return section.items.some((i) => [i, ...(i.children ?? [])].some((l) => isLinkActive(l.href, pathname, view)));
}

const LINK = "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";
const ACTIVE = "bg-primary-hover text-white shadow-sm";
const IDLE = "text-primary-soft hover:bg-primary-hover/50 hover:text-white";

function SidebarLink({ item, active, small = false }: { item: NavLink; active: boolean; small?: boolean }) {
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={cn(LINK, active ? ACTIVE : IDLE)}>
      <item.icon className={cn(small ? "w-4 h-4" : "w-5 h-5", "shrink-0 opacity-90")} aria-hidden="true" />
      <span className="truncate">{item.name}</span>
    </Link>
  );
}

/** One link, with the pages that belong to it indented underneath. */
function SidebarItem({ item, pathname, view }: { item: NavLink; pathname: string; view: string | null }) {
  const link = <SidebarLink item={item} active={isLinkActive(item.href, pathname, view)} />;
  if (!item.children?.length) return link;
  return (
    <div className="flex flex-col gap-0.5">
      {link}
      <div role="group" aria-label={item.name} className="ml-5 flex flex-col gap-0.5 border-l border-primary-hover/60 pl-2">
        {item.children.map((c) => <SidebarLink key={c.href} item={c} active={isLinkActive(c.href, pathname, view)} small />)}
      </div>
    </div>
  );
}

/**
 * The app sidebar: Dashboard, then the sections this person may use (Me, Sales, Demos, Mentoring, People, Finance, Admin), each with a heading
 * that opens and closes it. What appears is decided in sidebar-navigation from permissions. Long menus start with every section closed
 * except the current one, and each person's choice is remembered in this browser.
 */
export function Sidebar({ user }: { user: any }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { hasPermission } = usePermissions();

  const handleLogout = async () => {
    try {
      await logout();
      router.push("/login");
    } catch (e) {
      showError(e, 'Could not sign you out.');
    }
  };

  const isCeo = user?.roles?.includes('CEO') || hasPermission('analytics.ceo.read');
  const sections = getNavSections(hasPermission, { isCeo: Boolean(isCeo), roles: user?.roles ?? [] });
  const mentoringGroup = seesMentoringWork(hasPermission);

  const [collapsed, setCollapsed] = React.useState<NavSectionKey[]>(() => defaultCollapsedSections(sections, pathname));
  // The remembered choice is read after the first paint, as the server cannot see it.
  React.useEffect(() => {
    const stored = readStoredCollapsed();
    if (stored) setCollapsed(stored);
  }, []);

  // The section holding the page being shown opens by itself.
  const currentKey = sections.find((s) => isSectionCurrent(s, pathname))?.key;
  React.useEffect(() => {
    if (currentKey) setCollapsed((prev) => (prev.includes(currentKey) ? prev.filter((k) => k !== currentKey) : prev));
  }, [currentKey]);

  const toggle = (key: NavSectionKey) => {
    setCollapsed((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try {
        window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        // A browser that refuses storage simply forgets the choice.
      }
      return next;
    });
  };
  const listProps: SectionListProps = { sections, collapsed, toggle, pathname, mentoringGroup, hasPermission };

  return (
    <aside className="w-full lg:w-64 bg-primary text-white flex flex-col h-full border-r border-primary-hover shadow-lg">
      <div className="h-16 flex-shrink-0 flex items-center px-6 border-b border-primary-hover">
        <span className="font-bold text-xl tracking-tight">EL SCORE OS</span>
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto py-4 flex flex-col gap-3 px-3 custom-scrollbar">
        <SidebarLink item={{ name: "Dashboard", href: "/dashboard", icon: LayoutDashboard }} active={isNavItemActive("/dashboard", pathname)} />

        {/* The ?view= value lights the Demos queue links; it is read under Suspense, as Next.js requires for search params. */}
        <React.Suspense fallback={<SectionList {...listProps} view={null} />}>
          <SectionListWithView {...listProps} />
        </React.Suspense>
      </nav>
      <div className="p-4 border-t border-primary-hover flex-shrink-0">
        <div className="mb-4 px-3 flex flex-col gap-1 overflow-hidden">
          <p className="text-sm font-medium text-white truncate">{user?.email}</p>
          <p className="text-xs text-primary-soft truncate">
            {user?.roles?.map(roleLabel).join(', ')}
          </p>
        </div>
        <button
          onClick={handleLogout}
          className="flex items-center gap-3 px-3 py-2.5 w-full rounded-md text-sm font-medium text-primary-soft hover:bg-primary-hover/50 hover:text-white transition-colors"
        >
          <LogOut className="w-5 h-5 opacity-90" />
          Sign Out
        </button>
      </div>
    </aside>
  );
}

interface SectionListProps {
  sections: NavSection[];
  collapsed: NavSectionKey[];
  toggle: (key: NavSectionKey) => void;
  pathname: string;
  mentoringGroup: boolean;
  hasPermission: (perm: string) => boolean;
}

function SectionListWithView(props: SectionListProps) {
  const view = useSearchParams()?.get("view") ?? null;
  return <SectionList {...props} view={view} />;
}

/** The sidebar sections, each with a heading that opens and closes it. */
function SectionList({ sections, collapsed, toggle, pathname, mentoringGroup, hasPermission, view }: SectionListProps & { view: string | null }) {
  return (
    <>
        {sections.map((section) => {
          const open = !collapsed.includes(section.key);
          const current = isSectionCurrent(section, pathname, view);
          const listId = `sidebar-section-${section.key}`;
          if (section.headless) {
            return (
              <div key={section.key} className="-mt-2.5 flex flex-col gap-0.5" data-testid={listId}>
                {section.items.map((item) => <SidebarItem key={item.href} item={item} pathname={pathname} view={view} />)}
              </div>
            );
          }
          return (
            <div key={section.key} className="flex flex-col gap-0.5" data-testid={listId}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={listId + "-items"}
                onClick={() => toggle(section.key)}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
                  current ? "text-white" : "text-primary-soft/80 hover:text-white",
                )}
              >
                <span>{section.label}</span>
                {open ? <ChevronDown className="h-4 w-4 opacity-75" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 opacity-75" aria-hidden="true" />}
              </button>
              {open && (
                <div id={listId + "-items"} className="flex flex-col gap-0.5">
                  {section.key === "mentoring" && mentoringGroup ? (
                    <React.Suspense fallback={null}>
                      <MentoringNav hasPermission={hasPermission} bare />
                    </React.Suspense>
                  ) : (
                    section.items.map((item) => <SidebarItem key={item.href} item={item} pathname={pathname} view={view} />)
                  )}
                </div>
              )}
            </div>
          );
        })}
    </>
  );
}
