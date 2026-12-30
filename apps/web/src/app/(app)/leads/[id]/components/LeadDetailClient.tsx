"use client";

import { fmtIstDate, fmtIstDateTime } from '@/lib/time';
import * as React from 'react';
import { getLeadAction, archiveLeadAction, unarchiveLeadAction, reopenLeadAction } from '../../actions';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { usePermissions, useAuth } from '@/components/providers/AuthProvider';
import { canBookDemoForLead } from '@/lib/demo/booking-rules';
import { familyStatusLabel } from '@/lib/leads/family-admission';
import { canArchiveLead, openDemosOf } from '@/lib/leads/lead-status';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Mail, User, Phone, Clock, FileText, CheckCircle, Calendar, Users, DollarSign, Activity, AlertCircle, MessageSquare, RefreshCw, ArrowLeft } from 'lucide-react';
import { FamilyChildren } from '../../components/FamilyChildren';
import { LeadStatusChangeDialog } from './LeadStatusChangeDialog';
import { ReassignDialog } from './ReassignDialog';
import { BookDemoDialog } from './BookDemoDialog';
import { leadLabel } from '../../../follow-ups/lead-label';
import { FollowUpManager } from './FollowUpManager';
import { SalesNotes } from './SalesNotes';
import { UnifiedTimeline } from './UnifiedTimeline';
import { FinanceTab } from './FinanceTab';
import { DemosTab } from './DemosTab';
import { StudentWorkspace } from './StudentWorkspace';
import { EditLeadDialog } from './EditLeadDialog';
import { LeadDistributionHistory } from './LeadDistributionHistory';
import { LeadStatusHistory } from './LeadStatusHistory';
import { MentoringHandoverStatus } from './MentoringHandoverStatus';
import { plainError } from '@/lib/errors/plain-error';
import { showError } from '@/lib/errors/notify';
import { plainWords } from '@/lib/plain-words';

type TabId = 'students' | 'followups' | 'demos' | 'finance' | 'notes' | 'history' | 'assignments';

interface LeadDetailClientProps {
  leadId: string;
  initialLead?: any;
  initialError?: string | null;
}

export function LeadDetailClient({ leadId, initialLead = null, initialError = null }: LeadDetailClientProps) {
  const [lead, setLead] = React.useState<any>(initialLead);
  const [loading, setLoading] = React.useState(!initialLead && !initialError);
  const [error, setError] = React.useState<string | null>(initialError);
  // Quotation alerts open the Finance tab.
  const openOn = useSearchParams().get('tab');
  const [activeTab, setActiveTab] = React.useState<TabId>(openOn === 'finance' ? 'finance' : 'students');
  
  const [isStatusOpen, setIsStatusOpen] = React.useState(false);
  const [isDemoOpen, setIsDemoOpen] = React.useState(false);
  const [isReassignOpen, setIsReassignOpen] = React.useState(false);
  const [isEditOpen, setIsEditOpen] = React.useState(false);
  const [archiveBusy, setArchiveBusy] = React.useState(false);
  const [archiveError, setArchiveError] = React.useState<string | null>(null);

  const { hasPermission } = usePermissions();
  const { effectiveUser } = useAuth();

  const loadLead = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getLeadAction(leadId);
      setLead(res);
    } catch (e: any) {
      setError(plainError(e, 'Could not load lead details.'));
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  React.useEffect(() => {
    if (!initialLead && !initialError) {
      loadLead();
    }
  }, [initialLead, initialError, loadLead]);

  async function setArchived(run: typeof archiveLeadAction) {
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      const res = await run(leadId);
      if (res.ok) await loadLead();
      else setArchiveError(res.message);
    } catch (e) {
      setArchiveError(plainError(e, 'Could not save this.'));
    } finally {
      setArchiveBusy(false);
    }
  }

  if (loading && !lead) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="bg-white p-6 rounded-lg border border-slate-200 shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="h-8 w-48 bg-slate-200 rounded"></div>
            <div className="h-6 w-24 bg-slate-200 rounded-full"></div>
          </div>
          <div className="h-4 w-64 bg-slate-200 rounded"></div>
        </div>
        <div className="bg-white p-6 rounded-lg border border-slate-200 shadow-sm flex items-center justify-center py-16 text-slate-500">
          <RefreshCw className="w-5 h-5 animate-spin mr-2 text-brand-600" />
          <span>Loading lead details...</span>
        </div>
      </div>
    );
  }

  if (error && !lead) {
    return (
      <Card className="border-red-200 bg-red-50/50">
        <CardContent className="p-8 text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center text-red-600 mb-4">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900 mb-2">Unable to Load Lead Details</h2>
          <p className="text-sm text-red-600 max-w-md mb-6">{error}</p>
          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={() => loadLead()} className="gap-2">
              <RefreshCw className="w-4 h-4" />
              Try Again
            </Button>
            <Link href="/leads">
              <Button variant="outline" className="gap-2">
                <ArrowLeft className="w-4 h-4" />
                Back to Leads
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!lead) {
    return (
      <Card className="border-slate-200">
        <CardContent className="p-8 text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 mb-4">
            <User className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900 mb-2">Lead Not Found</h2>
          <p className="text-sm text-slate-500 max-w-md mb-6">
            The requested lead could not be found or you may not have permission to view it.
          </p>
          <Link href="/leads">
            <Button variant="outline" className="gap-2">
              <ArrowLeft className="w-4 h-4" />
              Back to Leads
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  let tabs: { id: TabId | 'assignments'; label: string; icon: any }[] = [
    { id: 'students', label: 'Students', icon: Users },
    { id: 'followups', label: 'Follow-ups', icon: Clock },
    { id: 'demos', label: 'Demos', icon: Calendar },
    { id: 'finance', label: 'Finance', icon: DollarSign },
    { id: 'notes', label: 'Sales Notes', icon: FileText },
    { id: 'assignments', label: 'Assignment History', icon: User },
    { id: 'history', label: 'Timeline', icon: CheckCircle },
  ];

  if (effectiveUser?.roles?.includes('SALES_COUNSELLOR')) {
    tabs = tabs.filter(t => t.id !== 'assignments');
  }

  // The Demo team works on the family's details and demos (lead.work.demo); follow-ups, finance, sales notes and
  // assignment history stay with Sales, and the API does not send them that data.
  if (hasPermission('lead.work.demo') && !hasPermission('followup.read')) {
    tabs = tabs.filter(t => ['students', 'demos', 'history'].includes(t.id));
  }

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 bg-white p-6 rounded-lg border border-slate-200 shadow-sm">
        <div>
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <h1 className="text-2xl font-bold text-slate-900">{leadLabel(lead)}</h1>
            <Badge variant="info">{familyStatusLabel(lead)}</Badge>
            {lead.isArchived && <Badge variant="warning">ARCHIVED</Badge>}
            {hasPermission('lead.update') && (
              <Button variant="outline" size="sm" onClick={() => setIsEditOpen(true)}>Edit</Button>
            )}
          </div>
          <FamilyChildren lead={lead} showNextStep className="mb-3" />
          <div className="flex flex-wrap items-center gap-4 text-sm text-slate-500 mt-2">
            <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-md border border-slate-100">
              <Phone className="w-4 h-4 text-slate-400" />
              <span className="font-medium text-slate-700">{lead.primaryPhone}</span>
              <div className="flex items-center gap-1 ml-2 pl-2 border-l border-slate-200">
                <a href={`tel:${lead.primaryPhone}`} className="p-1 text-slate-400 hover:text-brand-600 hover:bg-brand-50 rounded transition-colors" title="Call">
                  <Phone className="w-4 h-4" />
                </a>
                {lead.primaryPhone && lead.primaryPhone.replace(/\D/g, '') && (
                  <a href={`https://wa.me/${lead.primaryPhone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="p-1 text-slate-400 hover:text-green-600 hover:bg-green-50 rounded transition-colors" title="WhatsApp" aria-label="Open WhatsApp">
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/></svg>
                  </a>
                )}
              </div>
            </div>
            
            {lead.email && (
              <a href={`mailto:${lead.email}`} className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-md border border-slate-100 font-medium text-slate-700 hover:text-brand-600" title="Email">
                <Mail className="w-4 h-4 text-slate-400" />
                {lead.email}
              </a>
            )}

            {(() => {
              const fups: any[] = lead.followUps || [];
              const open = fups.filter(f => f.status !== 'COMPLETED').sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
              const next = open[0];
              const overdue = next && (next.status === 'OVERDUE' || new Date(next.scheduledAt) < new Date());
              return (
                <button
                  type="button"
                  onClick={() => setActiveTab('followups')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-left ${overdue ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-slate-50 border-slate-100 text-slate-600'}`}
                  title="Open follow-ups"
                >
                  <Clock className="w-4 h-4" />
                  <span className="font-medium">
                    {next ? `${overdue ? 'Overdue' : 'Next follow-up'}: ${fmtIstDateTime(next.scheduledAt)}` : 'No follow-up scheduled'}
                  </span>
                  <span className="text-xs text-slate-500">· {fups.length} total, {fups.length - open.length} done</span>
                </button>
              );
            })()}
            <span className="flex items-center gap-1"><User className="w-4 h-4" /> Source: {plainWords(lead.source)}</span>
            <span className="flex items-center gap-1"><Clock className="w-4 h-4" /> Created: {fmtIstDate(lead.createdAt)}</span>
            <span className="flex items-center gap-1"><User className="w-4 h-4" /> Owner: {lead.assignedToUser?.employee?.firstName ? `${lead.assignedToUser.employee.firstName} ${lead.assignedToUser.employee.lastName}` : lead.assignedToUser?.email || lead.assignedToUserId || 'Unassigned'}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasPermission('lead.status.change') && (
            <Button onClick={() => setIsStatusOpen(true)} variant="outline">Change Status</Button>
          )}
          {hasPermission('demo.book') && canBookDemoForLead(lead) && (
            <Button onClick={() => setIsDemoOpen(true)} variant="outline">Book Demo</Button>
          )}
          {hasPermission('lead.reassign') && (
            <Button onClick={() => setIsReassignOpen(true)} variant="outline">Reassign</Button>
          )}
          {hasPermission('lead.archive') && canArchiveLead(lead) && (
            <Button disabled={archiveBusy} onClick={() => {
              if (confirm('Are you sure you want to archive this lead?')) void setArchived(archiveLeadAction);
            }} variant="outline" className="text-red-500 border-red-200 hover:bg-red-50 hover:text-red-600">Archive</Button>
          )}
          {hasPermission('lead.archive') && lead.isArchived && (
            <Button disabled={archiveBusy} onClick={() => setArchived(unarchiveLeadAction)} variant="outline">Unarchive</Button>
          )}
          {hasPermission('lead.reopen') && (lead.status === 'LOST' || lead.status === 'NOT_INTERESTED') && (
             <Button onClick={async () => {
               if (confirm('Are you sure you want to reopen this lead?')) {
                 try {
                   await reopenLeadAction(leadId);
                   loadLead();
                 } catch (e) { showError(e, 'Could not reopen this lead.'); }
               }
             }} variant="outline" className="text-blue-500 border-blue-200 hover:bg-blue-50 hover:text-blue-600">Reopen Lead</Button>
          )}
          {archiveError && <p role="alert" className="w-full text-sm text-red-600">{archiveError}</p>}
        </div>
      </div>

      {/* TABS */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex overflow-x-auto border-b border-slate-200 bg-slate-50/50">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-6 py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  isActive 
                    ? 'border-brand-500 text-brand-700 bg-white' 
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-brand-500' : 'text-slate-400'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="p-6">
          {activeTab === 'students' && (
            <StudentWorkspace lead={lead} onUpdate={loadLead} />
          )}
          {activeTab === 'followups' && (
            <FollowUpManager lead={lead} onUpdate={loadLead} />
          )}
          {activeTab === 'demos' && (
            <DemosTab
              lead={lead}
              onUpdate={loadLead}
              onBookDemo={canBookDemoForLead(lead) ? () => setIsDemoOpen(true) : undefined}
            />
          )}
          {activeTab === 'finance' && (
            <FinanceTab lead={lead} onUpdate={loadLead} />
          )}
          {activeTab === 'notes' && (
            <SalesNotes leadId={leadId} initialNotes={lead.salesNotes} />
          )}
          {activeTab === 'assignments' && (
            <LeadDistributionHistory leadId={leadId} />
          )}
          {activeTab === 'history' && (
            <div className="space-y-6">
              <MentoringHandoverStatus leadId={leadId} />
              <LeadStatusHistory leadId={leadId} />
              <UnifiedTimeline leadId={leadId} />
            </div>
          )}
        </div>
      </div>

      {isStatusOpen && <LeadStatusChangeDialog leadId={leadId} currentStatus={lead.status} openDemos={openDemosOf(lead)} isOpen={isStatusOpen} onClose={() => setIsStatusOpen(false)} onSuccess={loadLead} />}
      {isDemoOpen && canBookDemoForLead(lead) && (
        <BookDemoDialog
          lead={lead}
          isOpen={isDemoOpen}
          onClose={() => setIsDemoOpen(false)}
          onSuccess={() => {
            loadLead();
            setActiveTab('demos');
          }}
        />
      )}
      {isReassignOpen && <ReassignDialog leadId={leadId} isOpen={isReassignOpen} onClose={() => setIsReassignOpen(false)} onSuccess={loadLead} />}
      {isEditOpen && <EditLeadDialog lead={lead} isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} onSuccess={loadLead} />}
    </div>
  );
}
