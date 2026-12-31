"use client";

import { fmtIstDate } from '@/lib/time';
import * as React from 'react';
import { getLeadsAction, getEmployeesAction, unarchiveLeadAction } from '../actions';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { lastPage, usePage } from '@/lib/pagination';
import { Select } from '@/components/ui/Select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { useAuth, usePermissions } from '@/components/providers/AuthProvider';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, Plus, Calendar, User, ChevronRight, Upload, X } from 'lucide-react';
import { familyStatusLabel } from '@/lib/leads/family-admission';
import { LEAD_DATE_FILTERS } from '@/lib/leads/lead-date-ranges';
import { AssignLeadsDialog } from './AssignLeadsDialog';
import { CreateLeadDialog } from './CreateLeadDialog';
import { plainError } from '@/lib/errors/plain-error';
import { showLoadError } from '@/lib/errors/notify';
import { FamilyChildren } from './FamilyChildren';
import { ImportLeadsDialog } from './ImportLeadsDialog';

// ── Cache for instant back navigation ───────────────────────────────────────
let cachedState: {
  userId: string;
  leads: any[];
  search: string;
  status: string;
  source: string;
  classification: string;
  ownerId: string;
  followUpState: string;
  archived: boolean;
  limit: number;
  dateFrom: string;
  dateTo: string;
  activeQuick: string | null;
  total: number;
  pageAt: { key: string; page: number };
  scrollY: number;
} | null = null;

// ─── component ────────────────────────────────────────────────────────────────
export function LeadList() {
  const { effectiveUser } = useAuth();
  const viewerId = effectiveUser?.id ?? '';
  const viewerCache = cachedState?.userId === viewerId ? cachedState : null;
  const searchParams = useSearchParams();
  const urlStatus = searchParams?.get('status') ?? null;

  const [leads, setLeads] = React.useState<any[]>(viewerCache?.leads || []);
  const [loading, setLoading] = React.useState(!viewerCache?.leads?.length);
  const [error, setError] = React.useState<string | null>(null);

  const [search, setSearch] = React.useState(viewerCache?.search || '');
  const [debouncedSearch, setDebouncedSearch] = React.useState(viewerCache?.search || '');
  const [status, setStatus] = React.useState(urlStatus !== null ? urlStatus : (viewerCache?.status || ''));

  React.useEffect(() => {
    if (urlStatus !== null) {
      setStatus(urlStatus);
    }
  }, [urlStatus]);
  const [source, setSource] = React.useState(viewerCache?.source || '');
  const [classification, setClassification] = React.useState(viewerCache?.classification || '');
  const [ownerId, setOwnerId] = React.useState(viewerCache?.ownerId || '');
  const [followUpState, setFollowUpState] = React.useState(viewerCache?.followUpState || '');
  const [archived, setArchived] = React.useState(viewerCache?.archived || false);
  const [limit, setLimit] = React.useState(viewerCache?.limit || 20);

  // Date filters
  const [dateFrom, setDateFrom] = React.useState(viewerCache?.dateFrom || '');
  const [dateTo, setDateTo] = React.useState(viewerCache?.dateTo || '');
  const [activeQuick, setActiveQuick] = React.useState<string | null>(viewerCache?.activeQuick || null);

  const [employees, setEmployees] = React.useState<any[]>([]);
  const [isCreateOpen, setIsCreateOpen] = React.useState(false);
  const [unarchivingId, setUnarchivingId] = React.useState<string | null>(null);
  const [unarchiveError, setUnarchiveError] = React.useState<string | null>(null);

  const { hasPermission } = usePermissions();
  const router = useRouter();
  const [total, setTotal] = React.useState(viewerCache?.total || 0);
  const canReadAllLeads = hasPermission('lead.read-all');
  const canArchive = hasPermission('lead.archive');
  const filterKey = [debouncedSearch, status, source, classification, ownerId, followUpState, archived, dateFrom, dateTo, limit].join('|');
  const [page, setPage] = usePage(filterKey, viewerCache?.pageAt);
  const latest = React.useRef(0);
  const topRef = React.useRef<HTMLDivElement>(null);

  // Many leads at once: for the people who may reassign one.
  const canAssign = !archived && canReadAllLeads && hasPermission('lead.reassign');
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [isAssignOpen, setIsAssignOpen] = React.useState(false);
  const [isImportOpen, setIsImportOpen] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const allSelected = leads.length > 0 && leads.every((l) => selected.has(l.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(leads.map((l) => l.id)));

  // Restore scroll position
  React.useEffect(() => {
    if (cachedState?.userId === viewerId && cachedState.scrollY) {
      window.scrollTo(0, cachedState.scrollY);
    }
  }, [viewerId]);

  // Update cache whenever state changes
  React.useEffect(() => {
    const handleScroll = () => {
      if (cachedState) {
        cachedState.scrollY = window.scrollY;
      }
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  React.useEffect(() => {
    cachedState = {
      userId: viewerId,
      leads, search, status, source, classification, ownerId, followUpState, archived, limit,
      dateFrom, dateTo, activeQuick, total, pageAt: { key: filterKey, page },
      scrollY: cachedState?.userId === viewerId ? cachedState.scrollY : window.scrollY,
    };
  }, [viewerId, leads, search, status, source, classification, ownerId, followUpState, archived, limit, dateFrom, dateTo, activeQuick, total, filterKey, page]);


  // ── Load employees ──────────────────────────────────────────────────────────
  React.useEffect(() => {
    if (!canReadAllLeads) return;
    async function loadEmployees() {
      try {
        const res = await getEmployeesAction();
        const activeEmployees = (res.data || []).filter((emp: any) => {
          if (emp.employmentStatus !== 'ACTIVE') return false;
          return emp.user?.userRoles?.some((ur: any) =>
            ur.role?.code === 'SALES_HEAD' || ur.role?.code === 'SALES_COUNSELLOR'
          );
        });
        setEmployees(activeEmployees);
      } catch (err) {
        showLoadError(err, 'Could not load the sales team list.');
      }
    }
    loadEmployees();
  }, [canReadAllLeads]);

  // ── Debounce search ─────────────────────────────────────────────────────────
  React.useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(handler);
  }, [search]);

  // Another filter or page shows other leads, so nothing out of sight stays chosen.
  React.useEffect(() => { setSelected(new Set()); }, [filterKey, page]);

  // ── Apply quick filter ──────────────────────────────────────────────────────
  function applyQuick(label: string, getRange: () => { from: string; to: string }) {
    if (activeQuick === label) {
      // Toggle off
      setActiveQuick(null);
      setDateFrom('');
      setDateTo('');
    } else {
      const { from, to } = getRange();
      setActiveQuick(label);
      setDateFrom(from);
      setDateTo(to);
    }
  }

  function clearDates() {
    setActiveQuick(null);
    setDateFrom('');
    setDateTo('');
  }

  // ── Load leads ──────────────────────────────────────────────────────────────
  const loadLeads = React.useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.append('search', debouncedSearch);
      if (status) params.append('status', status);
      if (source) params.append('source', source);
      if (classification) params.append('classification', classification);
      if (canReadAllLeads && ownerId) params.append('assignedToUserId', ownerId);
      if (followUpState) params.append('followUpState', followUpState);
      if (dateFrom) params.append('dateFrom', dateFrom);
      if (dateTo) params.append('dateTo', dateTo);
      if (canArchive && archived) params.append('isArchived', 'true');
      params.append('limit', String(limit));
      params.append('page', String(page));

      const res = await getLeadsAction(params.toString());
      if (ticket !== latest.current) return; // another page or filter was chosen meanwhile
      const count = res?.pagination?.total ?? 0;
      if (page > lastPage(count, limit)) return setPage(lastPage(count, limit));
      setLeads(res?.data || []);
      setTotal(count);
    } catch (e: any) {
      if (ticket !== latest.current) return;
      setError(plainError(e, 'Could not load the leads.'));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [debouncedSearch, status, source, classification, ownerId, followUpState, archived, dateFrom, dateTo, limit, page, setPage, canReadAllLeads, canArchive]);


  React.useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  async function unarchive(id: string) {
    setUnarchivingId(id);
    setUnarchiveError(null);
    try {
      const res = await unarchiveLeadAction(id);
      if (res.ok) await loadLeads();
      else setUnarchiveError(res.message);
    } catch (e) {
      setUnarchiveError(plainError(e, 'Could not unarchive this lead.'));
    } finally {
      setUnarchivingId(null);
    }
  }

  function unarchiveButton(lead: any) {
    if (!canArchive || !lead.isArchived) return null;
    return (
      <Button variant="outline" size="sm" disabled={unarchivingId !== null} isLoading={unarchivingId === lead.id} onClick={(e) => { e.stopPropagation(); void unarchive(lead.id); }}>
        Unarchive
      </Button>
    );
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────
  function ownerName(lead: any) {
    const emp = lead.assignedToUser?.employee;
    if (emp?.firstName) return `${emp.firstName} ${emp.lastName}`;
    return lead.assignedToUser?.email ?? 'Unassigned';
  }

  const hasDateFilter = dateFrom || dateTo;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Leads</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAssign && hasPermission('lead.create') && (
            <Button variant="outline" onClick={() => setIsImportOpen(true)} className="flex items-center gap-2">
              <Upload className="w-4 h-4" /> Import leads
            </Button>
          )}
          {hasPermission('lead.create') && (
            <Button onClick={() => setIsCreateOpen(true)} className="flex items-center gap-2">
              <Plus className="w-4 h-4" /> Create Lead
            </Button>
          )}
        </div>
      </div>

      {/* Filter Card */}
      <Card className="p-4 space-y-4">
        {/* Row 1: Search + Status + Source */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              placeholder="Search by name or phone..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {/* Select wraps itself in a full-width box, so each filter sits in a fixed-width one; the search keeps the rest. */}
          <div className="w-full md:w-44 md:shrink-0">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="NEW">New</option>
            <option value="CONTACTED">Contacted</option>
            <option value="INTERESTED">Interested</option>
            <option value="DEMO_BOOKED">Demo Booked</option>
            <option value="DEMO_COMPLETED">Demo Completed</option>
            <option value="NEGOTIATION">Negotiation</option>
            <option value="NURTURE">Nurture</option>
            <option value="ENROLLED">Enrolled</option>
            <option value="NOT_INTERESTED">Not Interested</option>
            <option value="NO_RESPONSE">No Response</option>
            <option value="LOST">Lost</option>
            <option value="JUNK">Junk</option>
          </Select>
          </div>
          <div className="w-full md:w-40 md:shrink-0">
          <Select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All Sources</option>
            <option value="META_FACEBOOK">Facebook</option>
            <option value="INSTAGRAM">Instagram</option>
            <option value="GOOGLE">Google</option>
            <option value="WEBSITE">Website</option>
            <option value="REFERRAL">Referral</option>
            <option value="DIRECT">Direct</option>
            <option value="OTHER">Other</option>
          </Select>
          </div>
          <div className="w-full md:w-32 md:shrink-0">
          <Select
            value={String(limit)}
            onChange={(e) => { setLimit(Number(e.target.value)); }}
            title="Rows per page"
          >
            <option value="20">20 / page</option>
            <option value="50">50 / page</option>
            <option value="100">100 / page</option>
          </Select>
          </div>
        </div>

        {/* Row 2: Classification + Owner + Follow-up */}
        <div className="flex flex-col md:flex-row md:flex-wrap gap-3">
          <div className="w-full md:w-48 md:shrink-0">
          <Select value={classification} onChange={(e) => setClassification(e.target.value)}>
            <option value="">All Classifications</option>
            <option value="QUALIFIED">Qualified</option>
            <option value="NON_QUALIFIED">Non-Qualified</option>
            <option value="NO_RESPONSE">No Response</option>
            <option value="JUNK">Junk</option>
          </Select>
          </div>
          {canReadAllLeads && (
            <div className="w-full md:w-48 md:shrink-0">
            <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">All Owners</option>
              <option value="null">Unassigned</option>
              {employees.map(emp => (
                <option key={emp.id} value={emp.userId}>{emp.firstName} {emp.lastName}</option>
              ))}
            </Select>
            </div>
          )}
          <div className="w-full md:w-48 md:shrink-0">
          <Select value={followUpState} onChange={(e) => setFollowUpState(e.target.value)}>
            <option value="">All Follow-Ups</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="OVERDUE">Overdue</option>
            <option value="NONE">None</option>
          </Select>
          </div>
          {canArchive && (
            <div className="w-full md:w-48 md:shrink-0">
            <Select aria-label="Current or archived" value={archived ? 'ARCHIVED' : ''} onChange={(e) => setArchived(e.target.value === 'ARCHIVED')}>
              <option value="">Current leads</option>
              <option value="ARCHIVED">Archived leads</option>
            </Select>
            </div>
          )}
        </div>

        {/* Row 3: Date Filters */}
        <div className="border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="text-sm text-slate-500 shrink-0">Filter by date:</span>

            {/* Quick filter pills */}
            {LEAD_DATE_FILTERS.map(qf => (
              <button
                key={qf.label}
                onClick={() => applyQuick(qf.label, qf.getRange)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                  activeQuick === qf.label
                    ? 'bg-green-600 text-white border-green-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-green-400 hover:text-green-700'
                }`}
              >
                {qf.label}
              </button>
            ))}

            {/* Custom range */}
            <div className="flex items-center gap-2 ml-1">
              <input
                type="date"
                value={dateFrom}
                onChange={e => { setDateFrom(e.target.value); setActiveQuick(null); }}
                className="h-8 px-2 text-sm border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-green-500"
                title="From date"
              />
              <span className="text-slate-400 text-sm">→</span>
              <input
                type="date"
                value={dateTo}
                onChange={e => { setDateTo(e.target.value); setActiveQuick(null); }}
                min={dateFrom || undefined}
                className="h-8 px-2 text-sm border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-green-500"
                title="To date"
              />
            </div>

            {/* Clear */}
            {hasDateFilter && (
              <button
                onClick={clearDates}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-red-500 hover:bg-red-50 border border-red-200 transition-colors"
              >
                <X className="w-3 h-3" /> Clear
              </button>
            )}
          </div>

          {/* Active date label */}
          {hasDateFilter && (
            <p className="text-xs text-slate-400 mt-2 ml-6">
              Showing leads created
              {dateFrom && dateTo && dateFrom === dateTo
                ? ` on ${fmtIstDate(dateFrom)}`
                : <>
                    {dateFrom && ` from ${fmtIstDate(dateFrom)}`}
                    {dateTo && ` to ${fmtIstDate(dateTo)}`}
                  </>
              }
            </p>
          )}
        </div>
      </Card>

      {unarchiveError && <p role="alert" className="text-sm text-red-600">{unarchiveError}</p>}

      {notice && (
        <div role="status" className="flex items-center justify-between rounded-md bg-green-50 px-4 py-2 text-sm text-green-800">
          {notice}
          <button type="button" aria-label="Close message" onClick={() => setNotice(null)} className="p-1"><X className="h-4 w-4" /></button>
        </div>
      )}
      {canAssign && leads.length > 0 && (
        <div className={`flex flex-wrap items-center gap-3 ${selected.size ? 'sticky top-2 z-10 rounded-md border border-slate-200 bg-white px-4 py-2 shadow-sm' : 'md:hidden'}`}>
          <label className="flex items-center gap-2 text-sm md:hidden">
            <input type="checkbox" className="h-4 w-4" checked={allSelected} onChange={toggleAll} /> Select all shown
          </label>
          {selected.size > 0 && (
            <>
              <span className="text-sm font-medium">{selected.size} selected</span>
              <Button size="sm" onClick={() => { setNotice(null); setIsAssignOpen(true); }}>Assign</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
            </>
          )}
        </div>
      )}

      <div ref={topRef} aria-busy={loading} className={`scroll-mt-4 ${loading && leads.length ? 'opacity-60' : ''}`}>
      {/* Mobile cards */}
      <div className="md:hidden space-y-4">
        {loading && !leads.length ? (
          // Mobile skeleton
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white rounded-lg border border-slate-200 p-4 animate-pulse">
                <div className="flex justify-between items-start mb-3">
                  <div className="space-y-2">
                    <div className="h-4 bg-slate-200 rounded w-28" />
                    <div className="h-3 bg-slate-100 rounded w-20" />
                  </div>
                  <div className="h-5 bg-slate-200 rounded-full w-14" />
                </div>
                <div className="space-y-2">
                  <div className="h-3 bg-slate-100 rounded w-24" />
                  <div className="h-3 bg-slate-100 rounded w-20" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-8 text-red-500">{error}</div>
        ) : leads.length === 0 ? (
          <div className="text-center py-8 text-slate-500">No leads match your filters.</div>
        ) : (
          leads.map((lead) => {
            const isOverdue = !lead.isArchived && lead.nextFollowUpAt && new Date(lead.nextFollowUpAt) < new Date();
            return (
              <Card
                key={lead.id}
                className={`p-4 flex flex-col gap-3 cursor-pointer ${
                  isOverdue ? 'bg-red-50 border-red-100 hover:bg-red-100' : 'hover:bg-slate-50'
                }`}
                onClick={() => router.push(`/leads/${lead.id}`)}
              >
                <div className="flex justify-between items-start gap-3">
                  {canAssign && (
                    <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" aria-label={`Select ${lead.firstName || lead.primaryPhone}`} checked={selected.has(lead.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(lead.id)} />
                  )}
                  <div className="flex-1">
                    <h3 className="font-semibold text-slate-900">{lead.firstName} {lead.lastName}</h3>
                    <p className="text-sm text-slate-500 mt-0.5">{lead.primaryPhone}</p>
                  </div>
                  <Badge className="shrink-0">{familyStatusLabel(lead)}</Badge>
                </div>
                <FamilyChildren lead={lead} />
                <div className="flex flex-col gap-1.5 text-sm text-slate-600">
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 shrink-0" />
                    <span>{ownerName(lead)}</span>
                  </div>
                  {lead.nextFollowUpAt && (
                    <div className="flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>Follow-up: {fmtIstDate(lead.nextFollowUpAt)}</span>
                    </div>
                  )}
                  <span className="text-xs text-slate-400">
                    Created {fmtIstDate(lead.createdAt)}
                  </span>
                </div>
                <div className="flex justify-end gap-2 border-t border-slate-100 pt-2">
                  {unarchiveButton(lead)}
                  <Button variant="ghost" size="sm" className="flex items-center gap-1 text-blue-600 hover:text-blue-700">
                    View <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Desktop table */}
      <Card className="hidden md:block overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50">
              {canAssign && (
                <TableHead className="w-10">
                  <input type="checkbox" className="h-4 w-4 align-middle" aria-label="Select all leads shown" checked={allSelected} onChange={toggleAll} />
                </TableHead>
              )}
              <TableHead className="font-semibold text-slate-700">Parent Name</TableHead>
              <TableHead className="font-semibold text-slate-700">Phone</TableHead>
              <TableHead className="font-semibold text-slate-700">Status</TableHead>
              <TableHead className="font-semibold text-slate-700">Source</TableHead>
              <TableHead className="font-semibold text-slate-700">Owner</TableHead>
              <TableHead className="font-semibold text-slate-700">Next Follow-Up</TableHead>
              <TableHead className="font-semibold text-slate-700">Created</TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && !leads.length ? (
              // Desktop skeleton rows
              <>
                {Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i} className="animate-pulse">
                    {canAssign && <TableCell />}
                    <TableCell><div className="h-4 bg-slate-200 rounded w-28" /></TableCell>
                    <TableCell><div className="h-4 bg-slate-100 rounded w-24" /></TableCell>
                    <TableCell><div className="h-5 bg-slate-200 rounded-full w-16" /></TableCell>
                    <TableCell><div className="h-4 bg-slate-100 rounded w-20" /></TableCell>
                    <TableCell><div className="h-4 bg-slate-100 rounded w-20" /></TableCell>
                    <TableCell><div className="h-4 bg-slate-100 rounded w-16" /></TableCell>
                    <TableCell><div className="h-4 bg-slate-100 rounded w-16" /></TableCell>
                    <TableCell />
                  </TableRow>
                ))}
              </>
            ) : error ? (
              <TableRow>
                <TableCell colSpan={canAssign ? 9 : 8} className="text-center py-12 text-red-500">{error}</TableCell>
              </TableRow>
            ) : leads.length === 0 ? (
              <TableRow>
                <TableCell colSpan={canAssign ? 9 : 8} className="text-center py-12 text-slate-400">
                  No leads match your filters.
                </TableCell>
              </TableRow>
            ) : (
              leads.map((lead) => {
                const isOverdue = !lead.isArchived && lead.nextFollowUpAt && new Date(lead.nextFollowUpAt) < new Date();
                return (
                  <TableRow
                    key={lead.id}
                    className={`cursor-pointer transition-colors ${
                      isOverdue ? 'bg-red-50 hover:bg-red-100' : 'hover:bg-slate-50'
                    }`}
                    onClick={() => router.push(`/leads/${lead.id}`)}
                  >
                    {canAssign && (
                      <TableCell onClick={(e) => e.stopPropagation()} className="cursor-default">
                        <input type="checkbox" className="h-4 w-4 align-middle" aria-label={`Select ${lead.firstName || lead.primaryPhone}`} checked={selected.has(lead.id)} onChange={() => toggle(lead.id)} />
                      </TableCell>
                    )}
                    <TableCell className="font-medium text-slate-900">
                      {lead.firstName} {lead.lastName}
                      <FamilyChildren lead={lead} className="mt-1" />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-700">{lead.primaryPhone}</span>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity">
                          <a
                            href={`tel:${lead.primaryPhone}`}
                            onClick={e => e.stopPropagation()}
                            className="p-1 hover:bg-blue-50 hover:text-blue-600 rounded"
                            title="Call"
                          >
                            <svg className="w-3.5 h-3.5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                          </a>
                          {lead.primaryPhone && lead.primaryPhone.replace(/\D/g, '') && (
                            <a
                              href={`https://wa.me/${lead.primaryPhone.replace(/\D/g, '')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={e => e.stopPropagation()}
                              className="p-1 hover:bg-green-50 hover:text-green-600 rounded"
                              title="WhatsApp"
                              aria-label="Open WhatsApp"
                            >
                              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/></svg>
                            </a>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell><Badge className="whitespace-nowrap">{familyStatusLabel(lead)}</Badge></TableCell>
                    <TableCell>
                      <span className="text-sm text-slate-500 capitalize">{lead.source?.replace(/_/g, ' ').toLowerCase()}</span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-slate-700">{ownerName(lead)}</span>
                    </TableCell>
                    <TableCell>
                      <span className={`text-sm ${isOverdue ? 'text-red-600 font-medium' : 'text-slate-700'}`}>
                        {lead.nextFollowUpAt ? fmtIstDate(lead.nextFollowUpAt) : '-'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-slate-500">
                        {fmtIstDate(lead.createdAt)}
                      </span>
                    </TableCell>
                    <TableCell>
                      {unarchiveButton(lead) ?? <ChevronRight className="w-4 h-4 text-slate-400" />}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      </div>

      <Pagination page={page} pageSize={limit} total={total} onChange={setPage} noun="leads" topRef={topRef} disabled={loading} className="px-1 py-3" />

      {isAssignOpen && (
        <AssignLeadsDialog
          leadIds={[...selected]}
          people={employees}
          onClose={() => setIsAssignOpen(false)}
          onDone={(message) => { setIsAssignOpen(false); setSelected(new Set()); setNotice(message); void loadLeads(); }}
        />
      )}
      {isImportOpen && <ImportLeadsDialog people={employees} onClose={() => setIsImportOpen(false)} onImported={() => void (page === 1 ? loadLeads() : setPage(1))} />}
      <CreateLeadDialog isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} onSuccess={() => (page === 1 ? loadLeads() : setPage(1))} />
    </div>
  );
}
