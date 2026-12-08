"use client";

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/components/providers/AuthProvider';
import { getSettingsNavigationLinks, isSettingsTabActive, showsSettingsTabs } from './settings-navigation-links';

/**
 * The tab strip of the Settings area. It wraps onto a second line on wide screens rather than scrolling, and on a phone it
 * scrolls without a visible scrollbar, keeping the current tab in view.
 */
export function SettingsNavigation() {
  const pathname = usePathname() ?? '';
  const { hasPermission } = usePermissions();
  const activeRef = React.useRef<HTMLAnchorElement | null>(null);

  React.useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [pathname]);

  if (!showsSettingsTabs(pathname)) return null;

  const links = getSettingsNavigationLinks(hasPermission);

  return (
    <div className="border-b border-slate-200">
      <nav
        aria-label="Settings"
        className="-mb-px flex gap-x-6 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-visible"
      >
        {links.map((link) => {
          const isActive = isSettingsTabActive(link.href, pathname);
          return (
            <Link
              key={link.href}
              ref={isActive ? activeRef : undefined}
              href={link.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                isActive
                  ? 'border-brand-500 text-brand-600'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300',
                'inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2'
              )}
            >
              {link.name}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
