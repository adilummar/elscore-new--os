import * as React from 'react';
import { cookies } from 'next/headers';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopHeader } from '@/components/layout/TopHeader';
import { NavDrawerProvider, SidebarFrame } from '@/components/layout/NavDrawer';
import { isSessionOver } from '@/lib/auth/session-over';
import { redirect } from 'next/navigation';
import { AuthProvider } from '@/components/providers/AuthProvider';
import { GodViewBanner } from '@/components/god-view/GodViewBanner';
import { getGodViewProfile } from '@/app/(app)/god-view/actions';
import { fetchApi } from '@/lib/api/client';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // This fetches /auth/me WITH the X-God-View-Target header if active.
  // This means `effectiveUser` will naturally be the target user!
  let effectiveUser: any = null;
  try {
    effectiveUser = await fetchApi<any>('/auth/me');
  } catch (error) {
    // The API being down is not a reason to sign anyone out: show the error page, which can be tried again.
    if (!isSessionOver(error)) throw error;
  }
  
  if (!effectiveUser) {
    // A route handler renews the sign-in or clears its cookies, which a layout cannot do.
    redirect('/web-api/auth/clear-session');
  }

  // ── God View ───────────────────────────────────────────────────────────────
  const cookieStore = cookies();
  const godViewUserId = cookieStore.get('godViewUserId')?.value;

  let realUser = effectiveUser;
  let allUsers: any[] = [];

  // If God View is active, we need to fetch the real user to render the banner correctly.
  if (godViewUserId) {
    try {
      realUser = await fetchApi<any>('/auth/me', { skipGodView: true });
    } catch {
      // If we can't fetch the real user, they might be logged out.
    }
  }

  const isCeo = realUser?.roles?.includes('CEO');
  const canEnterGodView = isCeo;

  // Pre-load all users for the God View picker (CEO/Admin only)
  if (canEnterGodView) {
    try {
      const usersRes = await fetchApi<any>('/auth/god-view/users', { skipGodView: true });
      allUsers = usersRes ?? [];
    } catch {
      allUsers = [];
    }
  }

  const canActInGodView = godViewUserId && isCeo;

  return (
    <AuthProvider user={realUser} godViewUser={godViewUserId ? effectiveUser : null} allUsers={allUsers}>
      {/* Side windows start below the God View bar. Its height (h-11) is set here, and is nothing when the bar is not shown. */}
      <div className="flex h-screen bg-background flex-col overflow-hidden" style={godViewUserId ? ({ '--god-view-bar': '2.75rem' } as React.CSSProperties) : undefined}>
        {/* God View Banner — sticky at very top, above sidebar */}
        {godViewUserId && (
          <GodViewBanner
            targetUser={effectiveUser}
            canAct={!!canActInGodView}
          />
        )}
        <NavDrawerProvider>
          <div className="flex flex-1 min-h-0">
            <SidebarFrame>
              <Sidebar user={effectiveUser} />
            </SidebarFrame>
            <div className="flex-1 flex flex-col min-w-0">
              <TopHeader user={realUser} />
              <main className="flex-1 overflow-auto p-4 sm:p-6 lg:p-8 custom-scrollbar-dark">
                {children}
              </main>
            </div>
          </div>
        </NavDrawerProvider>
      </div>
    </AuthProvider>
  );
}