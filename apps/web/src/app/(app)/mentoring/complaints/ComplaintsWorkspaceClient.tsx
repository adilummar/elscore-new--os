"use client";

import * as React from 'react';
import { AlertCircle, ChevronRight, Clock, Filter, Plus, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import {
  CATEGORY_CHOICES,
  ComplaintDetail,
  ComplaintDraft,
  ComplaintList,
  ComplaintRow,
  emptyComplaintDraft,
  payloadOfComplaint,
  PRIORITY_CHOICES,
  PRIORITY_TONE,
  SLA_CHOICES,
  STAGE_TONE,
  STATUS_CHOICES,
  ackStateLabel,
  ackText,
  ackTone,
  minutesText,
  stillToTellText,
  whoOf,
} from '../complaint-view';
import { mentoringApi } from '../mentoring-client';
import { ListSkeleton, Overlay, PageHeader, StatusChip, chipTone } from '../mentoring-ui';
import { Call, ComplaintDetailView, ComplaintForm, confirmClose } from '../students/[id]/ComplaintsPanel';
import { dayLabel } from '../timetable-view';
import { pretty } from '../labels';
import { fmtDateTime } from '@/lib/time';
import { showLoadError } from '@/lib/errors/notify';

/** A category the list has no name for arrives as a code such as TUTOR_PUNCTUALITY; show it as words. */
const categoryText = (label: string) => (/^[A-Z0-9_]+$/.test(label) && label.includes('_') ? pretty(label) : label);

/** A moment in business time, 12-hour, with India time beside it. */
const when = (iso: string | null | undefined) => (iso ? fmtDateTime(iso) : '');

interface StudentOption {
  activationId: string;
  studentName: string;
  studentId?: string | null;
}

export function ComplaintsWorkspaceClient({
  canHandle,
  initialData,
}: {
  canHandle: boolean;
  initialData?: ComplaintList;
}) {
  // Filters
  const [studentQuery, setStudentQuery] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [sla, setSla] = React.useState('');
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [raisedBy, setRaisedBy] = React.useState('');
  const [tutors, setTutors] = React.useState<Array<{ userId: string; name: string }>>([]);

  // Data
  const [data, setData] = React.useState<ComplaintList | null>(initialData ?? null);
  const [students, setStudents] = React.useState<StudentOption[]>([]);
  const [open, setOpen] = React.useState<ComplaintDetail | null>(null);
  const [handlers, setHandlers] = React.useState<Array<{ userId: string; name: string }>>([]);
  const [creating, setCreating] = React.useState<ComplaintDraft | null>(null);
  const [selectedActivationId, setSelectedActivationId] = React.useState('');

  // UI state
  const [loading, setLoading] = React.useState(!initialData);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  // Query string for fetching complaints
  const buildQuery = React.useCallback(() => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (priority) params.set('priority', priority);
    if (status) params.set('status', status);
    if (sla) params.set('sla', sla);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    params.set('limit', '200');
    return params.toString() ? `?${params.toString()}` : '';
  }, [category, priority, status, sla, from, to]);

  const loadComplaints = React.useCallback(async () => {
    setLoading(true);
    try {
      const q = buildQuery();
      const res: ComplaintList = await mentoringApi(`/mentoring/complaints${q}`);
      setData(res);
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The complaints could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  React.useEffect(() => {
    void loadComplaints();
  }, [loadComplaints]);

  // Every student the user may log a complaint for, active ones included. The API gives at most 100 at a time.
  React.useEffect(() => {
    let live = true;
    void (async () => {
      const all: Array<{ activationId: string; studentName: string; studentId?: string | null }> = [];
      for (let page = 1, pages = 1; page <= pages; page += 1) {
        const res = await mentoringApi(`/mentoring/overview/students?pageSize=100&page=${page}`);
        all.push(...(res?.rows ?? []));
        pages = res?.pages ?? 1;
      }
      if (live) setStudents(all.map((r) => ({ activationId: r.activationId, studentName: r.studentName, studentId: r.studentId })));
    })().catch((e) => showLoadError(e, 'Could not load the students.'));
    return () => {
      live = false;
    };
  }, []);

  // The tutors of the chosen student, for a complaint from or about a tutor.
  React.useEffect(() => {
    setTutors([]);
    if (!selectedActivationId) return;
    let live = true;
    mentoringApi(`/mentoring/students/${selectedActivationId}/complaint-tutors`).then((t: Array<{ userId: string; name: string }>) => { if (live) setTutors(t); }).catch((e) => showLoadError(e, 'Could not load the tutors.'));
    return () => { live = false; };
  }, [selectedActivationId]);

  const dirty = React.useRef(false);
  const closeComplaint = () => { if (confirmClose(dirty.current)) { setOpen(null); setNotice(null); setActionError(null); } };
  const openFromList = (id: string) => { setNotice(null); void openComplaint(id); };
  const openComplaint = async (id: string) => {
    setActionError(null);
    try {
      const d: ComplaintDetail = await mentoringApi(`/mentoring/complaints/${id}`);
      setOpen(d);
      if (d.actions.canAssign && handlers.length === 0) {
        setHandlers(await mentoringApi('/mentoring/complaints/handlers'));
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'The complaint could not be opened.');
    }
  };

  const act = async (label: string, run: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(label);
    setActionError(null);
    setNotice(null);
    try {
      await run();
      setNotice(done);
      after?.();
      await loadComplaints();
      if (open) await openComplaint(open.id);
    } catch (e) {
      setActionError(e instanceof Error && e.message ? e.message : 'That could not be done.');
    }
    setBusy(null);
  };

  const call: Call = (label, path, body, done, after) =>
    void act(label, () => mentoringApi(path, 'POST', body), done, after);

  const handleCreateSubmit = () => {
    if (!selectedActivationId) {
      setActionError('Choose a student for this complaint.');
      return;
    }
    if (!creating) return;
    void act(
      'create',
      () => mentoringApi(`/mentoring/students/${selectedActivationId}/complaints`, 'POST', payloadOfComplaint(creating)),
      creating.raisedBy === 'MENTOR' ? 'The complaint is raised.' : 'The complaint is logged. Acknowledge it within 2 working hours.',
      () => {
        setCreating(null);
        setSelectedActivationId('');
      },
    );
  };

  // Client-side filtering by student name/ID
  const filteredRows = React.useMemo(() => {
    if (!data?.rows) return [];
    let rows = data.rows;
    if (studentQuery.trim()) {
      const q = studentQuery.toLowerCase().trim();
      rows = rows.filter(
        (r) =>
          r.studentName.toLowerCase().includes(q) ||
          r.parentName.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.number.toLowerCase().includes(q),
      );
    }
    if (raisedBy) rows = rows.filter((r) => (r.raisedBy ?? 'PARENT') === raisedBy);
    return rows;
  }, [data?.rows, studentQuery, raisedBy]);

  // Metric cards calculations
  const metrics = React.useMemo(() => {
    const allRows = data?.rows || [];
    const total = allRows.length;
    const newCount = allRows.filter((r) => r.status === 'NEW').length;
    const awaitingAck = allRows.filter(
      (r) =>
        r.ack.state !== 'RESOLVED' &&
        (r.ack.state === 'BREACHED' || r.ack.state === 'APPROACHING' || r.ack.state === 'WITHIN_SLA' || !r.ack.acknowledgedAt),
    ).length;
    const inProgress = allRows.filter((r) => r.status === 'IN_PROGRESS' || r.status === 'ASSIGNED').length;
    const waitingParentTutor = allRows.filter(
      (r) => r.status === 'WAITING_FOR_PARENT' || r.status === 'WAITING_FOR_TUTOR',
    ).length;
    const resolved = allRows.filter((r) => r.status === 'RESOLVED').length;
    const reopened = allRows.filter((r) => r.status === 'REOPENED' || r.reopenCount > 0).length;
    const slaBreached = allRows.filter((r) => r.ack.state === 'BREACHED').length;

    return { total, newCount, awaitingAck, inProgress, waitingParentTutor, resolved, reopened, slaBreached };
  }, [data?.rows]);

  const clearFilters = () => {
    setStudentQuery('');
    setCategory('');
    setPriority('');
    setStatus('');
    setSla('');
    setFrom('');
    setTo('');
    setRaisedBy('');
  };

  const hasFiltersActive = !!(studentQuery || category || priority || status || sla || from || to || raisedBy);
  const moreActive = !!(category || priority || sla || from || to || raisedBy);
  const activeCount = [studentQuery, category, priority, status, sla, from, to, raisedBy].filter(Boolean).length;
  type Tone = 'bad' | 'warn' | 'good' | 'plain';
  // Most urgent first: what is late, what is waiting for a first answer, what is new.
  const tiles: Array<{ key: string; label: string; value: number; tone: Tone; active: boolean; onClick: () => void }> = [
    { key: 'breach', label: 'SLA Breached', value: metrics.slaBreached, tone: metrics.slaBreached > 0 ? 'bad' : 'plain', active: sla === 'BREACHED', onClick: () => { setStatus(''); setSla('BREACHED'); } },
    { key: 'ack', label: 'Awaiting Ack', value: metrics.awaitingAck, tone: metrics.awaitingAck > 0 ? 'warn' : 'plain', active: sla === 'APPROACHING', onClick: () => { setStatus(''); setSla('APPROACHING'); } },
    { key: 'new', label: 'New', value: metrics.newCount, tone: metrics.newCount > 0 ? 'warn' : 'plain', active: status === 'NEW', onClick: () => { setStatus('NEW'); setSla(''); } },
    { key: 'progress', label: 'In Progress', value: metrics.inProgress, tone: 'plain', active: status === 'IN_PROGRESS', onClick: () => { setStatus('IN_PROGRESS'); setSla(''); } },
    { key: 'waiting', label: 'Waiting Parent/Tutor', value: metrics.waitingParentTutor, tone: 'plain', active: status === 'WAITING_FOR_PARENT', onClick: () => { setStatus('WAITING_FOR_PARENT'); setSla(''); } },
    { key: 'reopened', label: 'Reopened', value: metrics.reopened, tone: metrics.reopened > 0 ? 'warn' : 'plain', active: status === 'REOPENED', onClick: () => { setStatus('REOPENED'); setSla(''); } },
    { key: 'resolved', label: 'Resolved', value: metrics.resolved, tone: 'good', active: status === 'RESOLVED', onClick: () => { setStatus('RESOLVED'); setSla(''); } },
    { key: 'total', label: 'Total Assigned', value: metrics.total, tone: 'plain', active: !status && !sla, onClick: () => { setStatus(''); setSla(''); } },
  ];

  return (
    <div className="space-y-6" data-testid="complaints-workspace">
      <PageHeader title="Complaints" tip="Acknowledge each complaint within 2 working hours. The Mentoring Head answers those a Mentor raises." />
      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadComplaints()}
            disabled={loading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} />
            Refresh
          </Button>
          {notice && !open && <span role="status" className="text-xs font-medium text-emerald-700">{notice}</span>}
        </div>
        {canHandle && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setActionError(null);
              setCreating(emptyComplaintDraft());
            }}
            className="flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" />
            Log a Complaint
          </Button>
        )}
      </div>

      {/* Overview: what needs action first, then the rest */}
      <section aria-label="Complaints Overview" className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="complaints-metrics">
        {tiles.map((t) => (
          <button key={t.key} type="button" aria-pressed={t.active} onClick={t.onClick}
            className={`rounded-xl border p-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${t.active ? 'ring-2 ring-brand-500' : ''} ${t.tone === 'bad' ? 'border-red-200 bg-red-50 hover:border-red-400' : t.tone === 'warn' ? 'border-amber-200 bg-amber-50 hover:border-amber-400' : 'border-slate-200 bg-white hover:border-brand-500'}`}>
            <span className={`block text-3xl font-semibold leading-none ${t.tone === 'bad' ? 'text-red-800' : t.tone === 'warn' ? 'text-amber-800' : t.tone === 'good' ? 'text-emerald-700' : 'text-slate-900'}`}>{t.value}</span>
            <span className="mt-1.5 block text-sm font-medium text-slate-700">{t.label}</span>
          </button>
        ))}
      </section>

      {/* Filters: the two used most are always shown, the rest open on request */}
      <section aria-label="Complaints Filters" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="complaints-filter-bar">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Filter className="h-4 w-4 text-slate-600" aria-hidden="true" />
            Filter Complaints
            {activeCount > 0 && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">{activeCount} on</span>}
          </div>
          {hasFiltersActive && <Button type="button" size="sm" variant="ghost" onClick={clearFilters} className="min-h-11 text-sm">Clear All Filters</Button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Student / Parent / Number</label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-600" aria-hidden="true" />
              <Input placeholder="Search..." value={studentQuery} onChange={(e) => setStudentQuery(e.target.value)} className="pl-8 text-sm" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Status</label>
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All Statuses</option>
              {STATUS_CHOICES.map(([val, lbl]) => (<option key={val} value={val}>{lbl}</option>))}
            </Select>
          </div>
        </div>
        <details open={moreActive} className="group" data-testid="more-filters">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded text-sm font-medium text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <ChevronRight className="h-4 w-4 transition-transform motion-safe:duration-150 group-open:rotate-90" aria-hidden="true" />More filters
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Raised by</label>
              <Select value={raisedBy} onChange={(e) => setRaisedBy(e.target.value)}>
                <option value="">Everyone</option>
                <option value="PARENT">Parents</option>
                <option value="TUTOR">Tutors</option>
                <option value="MENTOR">Mentors</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Category</label>
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All Categories</option>
                {CATEGORY_CHOICES.map(([val, lbl]) => (<option key={val} value={val}>{lbl}</option>))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Priority</label>
              <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="">All Priorities</option>
                {PRIORITY_CHOICES.map(([val, lbl]) => (<option key={val} value={val}>{lbl}</option>))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">SLA Status</label>
              <Select value={sla} onChange={(e) => setSla(e.target.value)}>
                <option value="">All SLA Statuses</option>
                {SLA_CHOICES.map(([val, lbl]) => (<option key={val} value={val}>{lbl}</option>))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Received Date Range</label>
              <div className="grid grid-cols-2 gap-1">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
              </div>
            </div>
          </div>
        </details>
        {hasFiltersActive && <p className="border-t border-slate-100 pt-2 text-sm text-slate-700" aria-live="polite">Showing {filteredRows.length} matching complaints</p>}
      </section>

      {/* Error displays */}
      {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}
      {actionError && !creating && !open && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm font-medium text-red-700">{actionError}</p>
      )}

      {/* Complaints Table */}
      <section aria-label="Complaints Table" className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs" data-testid="complaints-table-container">
        {loading && !data && (
          <div className="p-6"><ListSkeleton rows={4} label="Loading complaints" /></div>
        )}

        {!loading && filteredRows.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-600" data-testid="no-complaints-message">
            {hasFiltersActive ? 'No complaints match the selected filters.' : 'No complaints recorded.'}
          </div>
        )}

        {filteredRows.length > 0 && (
          <>
          <ul className="divide-y divide-slate-100 xl:hidden" aria-label="Complaints">
            {filteredRows.map((c: ComplaintRow) => (
              <li key={c.id} className={`space-y-3 p-4 ${c.ack.state === 'BREACHED' ? 'border-l-4 border-l-red-600' : ''}`} data-testid="complaint-card" data-id={c.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-slate-700">{c.number}</p>
                    <p className="text-base font-semibold leading-snug text-slate-900">{c.title}</p>
                    <p className="text-sm text-slate-700">{c.studentName} · Parent: {c.parentName}</p>
                  </div>
                  <StatusChip tone={chipTone(PRIORITY_TONE[c.priority])}>{c.priorityLabel}</StatusChip>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip tone={whoOf(c.raisedBy) === 'parent' ? 'neutral' : 'info'}>From a {whoOf(c.raisedBy)}</StatusChip>
                  <StatusChip tone="neutral">{categoryText(c.categoryLabel)}</StatusChip>
                  <StatusChip tone={chipTone(STAGE_TONE[c.stage])}>{c.statusLabel}</StatusChip>
                  {c.ack.state && <StatusChip tone={chipTone(ackTone(c.ack))}>{ackStateLabel(c.ack)}</StatusChip>}
                  {c.stillToTell && <StatusChip tone={chipTone('warning')}>{stillToTellText(c.raisedBy)}</StatusChip>}
                </div>
                <p className="text-sm text-slate-700">{ackText(c.ack)} · Received {when(c.receivedAt)}</p>
                <Button type="button" size="sm" variant="outline" className="min-h-11 w-full" onClick={() => openFromList(c.id)} data-testid="open-complaint-card-btn">Open the complaint</Button>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full text-left text-sm" data-testid="complaints-table">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Number</th>
                  <th className="px-3 py-2.5">Title</th>
                  <th className="px-3 py-2.5">Student</th>
                  <th className="px-3 py-2.5">Parent</th>
                  <th className="px-3 py-2.5">From</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5">Priority</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Received</th>
                  <th className="px-3 py-2.5">Ack SLA</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((c: ComplaintRow) => (
                  <tr key={c.id} className="hover:bg-slate-50/75 transition-colors" data-testid="complaint-row" data-id={c.id}>
                    <td className={`px-3 py-2.5 font-mono text-xs font-semibold text-slate-700 ${c.ack.state === 'BREACHED' ? 'shadow-[inset_3px_0_0_0_#dc2626]' : ''}`}>{c.number}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900 max-w-xs truncate" title={c.title}>
                      {c.title}
                    </td>
                    <td className="px-3 py-2.5 text-slate-800">{c.studentName}</td>
                    <td className="px-3 py-2.5 text-slate-600">{c.parentName}</td>
                    <td className="px-3 py-2.5"><StatusChip tone={whoOf(c.raisedBy) === 'parent' ? 'neutral' : 'info'}>{c.raisedByLabel ?? 'Parent'}</StatusChip></td>
                    <td className="px-3 py-2.5">
                      <StatusChip tone="neutral">{categoryText(c.categoryLabel)}</StatusChip>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusChip tone={chipTone(PRIORITY_TONE[c.priority])}>{c.priorityLabel}</StatusChip>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusChip tone={chipTone(STAGE_TONE[c.stage])}>{c.statusLabel}</StatusChip>
                      {c.stillToTell && <div className="mt-1"><StatusChip tone={chipTone('warning')}>{stillToTellText(c.raisedBy)}</StatusChip></div>}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">{when(c.receivedAt)}</td>
                    <td className="px-3 py-2.5">
                      <div className="space-y-0.5">
                        {c.ack.state && (
                          <StatusChip tone={chipTone(ackTone(c.ack))}>
                            {ackStateLabel(c.ack)}
                          </StatusChip>
                        )}
                        <p className="text-xs text-slate-600 truncate max-w-[180px]" title={ackText(c.ack)}>
                          {ackText(c.ack)}
                        </p>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openFromList(c.id)}
                        data-testid="open-complaint-btn"
                      >
                        Open
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      {open && (
        <Overlay testId="complaint-drawer" title={open.title} subtitle={`Complaint ${open.number}, ${open.studentName}`} closeLabel="Close drawer" onClose={closeComplaint}>
          <ComplaintDetailView
            key={open.id}
            c={open}
            handlers={handlers}
            busy={busy !== null}
            error={actionError}
            notice={notice}
            call={call}
            onClose={closeComplaint}
            inDrawer
            onDirty={(d) => { dirty.current = d; }}
          />
        </Overlay>
      )}

      {creating && (
        <Overlay variant="dialog" size="lg" testId="log-complaint-modal" title="Log a complaint" closeLabel="Close" onClose={() => { setCreating(null); setSelectedActivationId(''); }}>
          <div className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="log-complaint-student" className="block text-sm font-medium text-slate-700">
              Student <span className="text-red-600">required</span>
            </label>
            <Select
              id="log-complaint-student"
              value={selectedActivationId}
              onChange={(e) => {
                setSelectedActivationId(e.target.value);
                const st = students.find((x) => x.activationId === e.target.value);
                if (st && creating) {
                  setCreating({ ...creating, parentName: creating.parentName || '' });
                }
              }}
            >
              <option value="">Choose an assigned student</option>
              {students.map((s) => (
                <option key={s.activationId} value={s.activationId}>
                  {s.studentName} {s.studentId ? `(${s.studentId})` : ''}
                </option>
              ))}
            </Select>
          </div>

          <ComplaintForm
            draft={creating}
            tutors={tutors}
            busy={busy !== null}
            error={actionError}
            onChange={setCreating}
            onCancel={() => { setCreating(null); setSelectedActivationId(''); }}
            onSubmit={handleCreateSubmit}
          />
          </div>
        </Overlay>
      )}
    </div>
  );
}
