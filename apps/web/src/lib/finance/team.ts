/** Finance team permissions (Finance Head, owner decision 2026-12-22). Mirrors GET /finance/team. */
export type TeamPermissionState = 'ROLE' | 'GRANT' | 'REMOVE';

export interface TeamCatalogGroup {
  group: string;
  permissions: Array<{ code: string; description: string | null }>;
}

export interface TeamMemberPermission {
  code: string;
  fromRole: boolean;
  state: TeamPermissionState;
  effective: boolean;
  reason: string | null;
  changedAt: string | null;
}

export interface TeamMember {
  userId: string;
  name: string | null;
  email: string;
  employeeNumber: string | null;
  roles: Array<{ code: string; name: string }>;
  changes: number;
  permissions: TeamMemberPermission[];
}

export interface TeamView {
  catalog: TeamCatalogGroup[];
  members: TeamMember[];
}

export interface TeamHistoryRow {
  id: string;
  userId: string;
  person: string | null;
  code: string;
  effect: 'GRANT' | 'REMOVE';
  reason: string | null;
  setAt: string;
  setBy: string | null;
  endedAt: string | null;
  endedBy: string | null;
}
