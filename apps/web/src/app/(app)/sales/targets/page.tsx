"use client";
import * as React from 'react';
import { indiaTodayIso } from '@/lib/time';
import { getMyTargetProgressAction, getAllTargetsAction, setTargetAction, getTeamTargetAction, setTeamBundleAction, deleteTargetAction, deleteTeamTargetAction } from '../actions';
import { getEmployeesAction } from '@/app/(app)/leads/actions';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { usePermissions } from '@/components/providers/AuthProvider';
import { Plus, Trash2, Edit2 } from 'lucide-react';
import { showError, showProblem } from '@/lib/errors/notify';
import type { ActionResult } from '@/lib/api/action-result';
import { moneyParts, moneyTarget, targetMoney, teamLimitError, teamLimits, type Money } from '@/lib/sales/targets';

export default function TargetsPage() {
  const [myProgress, setMyProgress] = React.useState<any>(null);
  const [allTargets, setAllTargets] = React.useState<any[]>([]);
  const [employees, setEmployees] = React.useState<any[]>([]);
  const [teamTargetData, setTeamTargetData] = React.useState<any>(null);
  const { hasPermission } = usePermissions();
  const canManageTargets = hasPermission('target.manage');
  const canReadTeam = hasPermission('target.read.team');

  const isTeamView = canReadTeam;

  const [thisYear, thisMonth] = indiaTodayIso().split('-').map(Number) as [number, number, number];
  const [month, setMonth] = React.useState(thisMonth);
  const [year, setYear] = React.useState(thisYear);

  // Modal State
  const [isModalOpen, setIsModalOpen] = React.useState(false);
  const [targetMode, setTargetMode] = React.useState<'TEAM' | 'INDIVIDUAL'>('TEAM');

  // Individual Form State
  const [indUserId, setIndUserId] = React.useState('');
  const [indType, setIndType] = React.useState('CONVERSION_PERCENTAGE');
  const [indValue, setIndValue] = React.useState('');
  const [indValueInr, setIndValueInr] = React.useState('');

  // Team Form State
  const [teamVal, setTeamVal] = React.useState('');
  const [teamValInr, setTeamValInr] = React.useState('');
  const [allocations, setAllocations] = React.useState<{userId: string, targetValue: string, targetValueInr: string}[]>([]);

  const load = async () => {
    try {
      const my = await getMyTargetProgressAction(month.toString(), year.toString());
      setMyProgress(my);

      if (isTeamView) {
        const all = await getAllTargetsAction(month.toString(), year.toString());
        setAllTargets(all || []);
        
        if (canManageTargets) {
          const emps = await getEmployeesAction();
          const empsData = emps.data || [];
          setEmployees(empsData);
          // Find Sales department ID safely (department relation might not be included)
          const salesEmp = empsData.find((e: any) => e.user?.userRoles?.some((r: any) => r.role.code.startsWith('SALES')));
          const salesDept = salesEmp?.departmentId;
          if (salesDept) {
             const tt = await getTeamTargetAction(salesDept, month.toString(), year.toString());
             setTeamTargetData(tt);
          }
        }
      }
    } catch (e) {
      showError(e, 'Could not load the targets.');
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => { load(); }, [month, year, isTeamView, canManageTargets]);

  const handleOpenModal = () => {
    setIndUserId('');
    setIndValue('');
    setIndValueInr('');
    setTeamVal('');
    setTeamValInr('');
    setAllocations([]);
    setIsModalOpen(true);
  };

  const handleAddAllocation = () => {
    setAllocations([...allocations, { userId: '', targetValue: '', targetValueInr: '' }]);
  };

  const handleRemoveAllocation = (index: number) => {
    setAllocations(allocations.filter((_, i) => i !== index));
  };

  const handleAllocationChange = (index: number, field: 'userId' | 'targetValue' | 'targetValueInr', value: string) => {
    const newAlloc = [...allocations];
    newAlloc[index][field] = value;
    setAllocations(newAlloc);
  };

  const handleEditTeam = () => {
    setTargetMode('TEAM');
    setTeamVal(filled(teamTargetData.teamTarget.targetValue));
    setTeamValInr(filled(teamTargetData.teamTarget.targetValueInr));
    const allocs = allTargets
      .filter(t => t.targetType === 'REVENUE_AED')
      .map(t => ({ userId: t.userId, targetValue: filled(t.targetValue), targetValueInr: filled(t.targetValueInr) }));
    setAllocations(allocs);
    setIsModalOpen(true);
  };

  const handleDeleteTeam = async () => {
    if (!confirm('Are you sure you want to delete the overall team target? This will NOT delete individual targets.')) return;
    try {
       await deleteTeamTargetAction(teamTargetData.teamTarget.departmentId, month, year);
       load();
    } catch (e: any) { showError(e, 'Could not save the target.'); }
  };

  const handleEditIndividual = (target: any) => {
    setTargetMode('INDIVIDUAL');
    setIndUserId(target.userId);
    setIndType(target.targetType);
    setIndValue(target.targetType === 'REVENUE_AED' ? filled(target.targetValue) : String(target.targetValue));
    setIndValueInr(filled(target.targetValueInr));
    setIsModalOpen(true);
  };

  const handleDeleteIndividual = async (id: string) => {
    if (!confirm('Are you sure you want to delete this target?')) return;
    try {
      await deleteTargetAction(id);
      load();
    } catch (e: any) { showError(e, 'Could not save the target.'); }
  };

  const salesDept = employees.find((e: any) => e.user?.userRoles?.some((r: any) => r.role.code.startsWith('SALES')))?.departmentId;
  const teamTargets = allTargets.filter((t) => t.user?.employee?.departmentId === salesDept);
  const inSalesDept = employees.some((e: any) => e.userId === indUserId && e.departmentId === salesDept);
  const given = allocations.filter((a) => a.userId);
  const limits = targetMode === 'TEAM'
    ? teamLimits(typed(teamVal, teamValInr), given.map((a) => typed(a.targetValue, a.targetValueInr)), savedFor(teamTargets, given.map((a) => a.userId)))
    : indType === 'REVENUE_AED' && inSalesDept && teamTargetData?.teamTarget
      ? teamLimits(typed(teamTargetData.teamTarget.targetValue, teamTargetData.teamTarget.targetValueInr), [typed(indValue, indValueInr)], savedFor(teamTargets, [indUserId]))
      : [];
  const limitError = teamLimitError(limits);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (limitError) return;
    try {
      if (targetMode === 'INDIVIDUAL') {
        if (!indUserId) return showProblem('Choose a counsellor.');
        if (indType === 'REVENUE_AED') {
          const money = moneyTarget(indValue, indValueInr);
          if (!money.ok) return showProblem(money.error);
          await saved(setTargetAction(indUserId, month, year, indType, money.aed, money.inr));
        } else {
          if (!indValue) return showProblem('Enter the target.');
          await saved(setTargetAction(indUserId, month, year, indType, parseFloat(indValue)));
        }
      } else {
        const team = moneyTarget(teamVal, teamValInr);
        if (!team.ok) return showProblem(team.error);
        if (!salesDept) return showProblem('No Sales team member has a department yet. Set it in Employees.');
        
        const validAllocations = allocations
          .filter(a => a.userId && (Number(a.targetValue) > 0 || Number(a.targetValueInr) > 0))
          .map(a => ({
            userId: a.userId,
            targetType: 'REVENUE_AED',
            targetValue: Number(a.targetValue || 0),
            targetValueInr: Number(a.targetValueInr || 0),
          }));

        await saved(setTeamBundleAction(salesDept, month, year, 'REVENUE_AED', team.aed, team.inr, validAllocations));
      }
      setIsModalOpen(false);
      load();
    } catch (e: any) {
      showError(e, 'Could not save the target.');
    }
  };

  const getUserDisplayName = (u: any) => {
    if (u?.employee?.firstName) return `${u.employee.firstName} ${u.employee.lastName}`;
    return u?.email || 'Unknown';
  };

  const activeSalesEmployees = employees.filter(e => e.employmentStatus === 'ACTIVE' && e.user?.userRoles?.some((r: any) => r.role.code.startsWith('SALES')));

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold">Sales Targets</h1>
        </div>
        <div className="flex gap-4 items-center">
          <Select value={month} onChange={(e) => setMonth(parseInt(e.target.value))}>
            {Array.from({length: 12}, (_, i) => i + 1).map(m => (
              <option key={m} value={m}>{new Date(0, m - 1).toLocaleString('default', { month: 'long' })}</option>
            ))}
          </Select>
          <Select value={year} onChange={(e) => setYear(parseInt(e.target.value))}>
            {[thisYear - 1, thisYear, thisYear + 1].map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </Select>
          {canManageTargets && (
            <Button onClick={handleOpenModal} className="ml-2">Set Target</Button>
          )}
        </div>
      </div>

      {isTeamView && teamTargetData && teamTargetData.teamTarget && (
        <Card className="p-6 bg-slate-50 border-brand-200">
          <div className="flex justify-between items-start">
            <div>
              <h2 className="text-xl font-bold text-slate-800">Overall Team Target Completion</h2>
            </div>
            {canManageTargets && (
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handleEditTeam}><Edit2 className="w-4 h-4 mr-2" /> Edit</Button>
                <Button variant="outline" size="sm" className="text-rose-600 hover:text-rose-700 hover:bg-rose-50" onClick={handleDeleteTeam}><Trash2 className="w-4 h-4 mr-2" /> Delete</Button>
              </div>
            )}
          </div>
          
          {teamParts(teamTargetData).map((p) => (
            <div key={p.currency} className="mt-6 space-y-4" data-testid={`team-target-${p.currency}`}>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="bg-white p-4 rounded-md shadow-sm border border-brand-200">
                  <div className="text-sm text-brand-600 font-medium">Team Target</div>
                  <div className="text-2xl font-bold text-brand-700">{targetMoney(p.currency, p.target)}</div>
                </div>
                <div className="bg-white p-4 rounded-md shadow-sm border">
                  <div className="text-sm text-emerald-600 font-medium">Team Actual Achieved</div>
                  <div className="text-2xl font-bold text-emerald-700">{targetMoney(p.currency, p.actual)}</div>
                </div>
                <div className="bg-white p-4 rounded-md shadow-sm border">
                  <div className="text-sm text-slate-500">Allocated to Staff</div>
                  <div className="text-xl font-semibold text-slate-700">{targetMoney(p.currency, p.allocated)}</div>
                </div>
                <div className="bg-white p-4 rounded-md shadow-sm border border-amber-200">
                  <div className="text-sm text-amber-600 font-medium">Head&apos;s Gap Responsibility</div>
                  <div className="text-xl font-bold text-amber-700">{targetMoney(p.currency, p.unallocated)}</div>
                </div>
              </div>
              <div className="bg-white p-5 rounded-md border shadow-sm">
                <div className="flex justify-between text-sm font-semibold mb-2">
                  <span className="text-slate-600">Sales Head / Team Progress ({p.currency})</span>
                  <span className="text-brand-600">{Math.round(p.progress)}%</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-4 overflow-hidden shadow-inner">
                  <div
                    className={`h-4 rounded-full transition-all duration-500 ${p.progress >= 100 ? 'bg-emerald-500' : 'bg-brand-500'}`}
                    style={{ width: `${Math.min(100, Math.max(0, p.progress))}%` }}
                  ></div>
                </div>
              </div>
            </div>
          ))}
        </Card>
      )}

      {isTeamView && !teamTargetData?.teamTarget && canManageTargets && (
        <Card className="p-6 bg-slate-50 border-dashed border-slate-300 flex flex-col items-center justify-center">
          <p className="text-slate-500 mb-4">No team target set for this month.</p>
          <Button variant="outline" onClick={handleOpenModal}>Set Target</Button>
        </Card>
      )}

      {/* Counsellor personal view */}
      {myProgress && (
        <Card className="p-6">
          <h2 className="text-lg font-semibold mb-4">
            {isTeamView ? 'My Target' : 'My Progress'} — {new Date(0, month - 1).toLocaleString('default', { month: 'long' })} {year}
          </h2>
          {myProgress.target ? (
            <div className="space-y-6">
              {lines(myProgress.target, myProgress.actual, myProgress.inr, myProgress.progress).map((l) => (
                <div key={l.key} className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div>
                    <div className="text-sm text-slate-500">Target Type</div>
                    <div className="font-semibold">{l.type}</div>
                  </div>
                  <div>
                    <div className="text-sm text-slate-500">Target</div>
                    <div className="font-bold text-xl">{l.target}</div>
                  </div>
                  <div>
                    <div className="text-sm text-slate-500">Actual</div>
                    <div className="font-bold text-xl text-brand-600">{l.actual}</div>
                  </div>
                  <div className="md:col-span-3">
                    <div className="text-sm font-medium mb-1 flex justify-between">
                      <span>Progress</span>
                      <span>{Math.round(l.progress * 100)}%</span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-2.5">
                      <div className="bg-brand-600 h-2.5 rounded-full" style={{ width: `${Math.min(100, Math.max(0, l.progress * 100))}%` }}></div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-slate-500 italic">No target set for this month.</p>
          )}
        </Card>
      )}

      {isTeamView && (
        <Card>
          <div className="p-4 flex justify-between items-center border-b">
            <h2 className="text-lg font-semibold">Individual Member Progress</h2>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Counsellor</TableHead>
                <TableHead>Target Type</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Actual</TableHead>
                <TableHead>Uncompleted Gap</TableHead>
                <TableHead>Progress</TableHead>
                {canManageTargets && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {allTargets.map(t => {
                const rows = lines(t, t.actual, t.inr, t.progressRatio);
                return (
                <TableRow key={t.id}>
                  <TableCell>{getUserDisplayName(t.user)}</TableCell>
                  <TableCell>{rows.map((l) => <div key={l.key} className="h-7 whitespace-nowrap">{l.type}</div>)}</TableCell>
                  <TableCell>{rows.map((l) => <div key={l.key} className="h-7 whitespace-nowrap">{l.target}</div>)}</TableCell>
                  <TableCell>{rows.map((l) => <div key={l.key} className="h-7 whitespace-nowrap">{l.actual}</div>)}</TableCell>
                  <TableCell>
                    {rows.map((l) => (
                      <div key={l.key} className="h-7 whitespace-nowrap">
                        {l.gap === null ? (
                          <span className="text-emerald-700 font-medium text-xs bg-emerald-50 px-2 py-1 rounded">Target Met</span>
                        ) : (
                          <span className="text-rose-600 font-medium">{l.gap} left</span>
                        )}
                      </div>
                    ))}
                  </TableCell>
                  <TableCell>
                    {rows.map((l) => (
                      <div key={l.key} className="flex h-7 items-center gap-2">
                        <div className="w-24 bg-slate-200 rounded-full h-2">
                          <div className={l.gap === null ? "bg-emerald-500 h-2 rounded-full" : "bg-brand-600 h-2 rounded-full"} style={{ width: `${Math.min(100, Math.max(0, l.progress * 100))}%` }}></div>
                        </div>
                        <span className="text-xs text-slate-500">{Math.round(l.progress * 100)}%</span>
                      </div>
                    ))}
                  </TableCell>
                  {canManageTargets && (
                    <TableCell className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="sm" aria-label="Edit target" onClick={() => handleEditIndividual(t)}><Edit2 className="w-4 h-4 text-slate-500 hover:text-slate-700" /></Button>
                      <Button variant="ghost" size="sm" aria-label="Delete target" onClick={() => handleDeleteIndividual(t.id)}><Trash2 className="w-4 h-4 text-rose-500 hover:text-rose-600" /></Button>
                    </TableCell>
                  )}
                </TableRow>
              )})}
              {allTargets.length === 0 && (
                <TableRow>
                  <TableCell colSpan={canManageTargets ? 7 : 6} className="text-center py-4 text-slate-500">No targets set for this month.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {canManageTargets && (
        <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)}>
          <div className="mb-6">
            <h2 className="text-xl font-bold">Set Targets</h2>
          </div>

          <div className="flex gap-2 p-1 bg-slate-100 rounded-md mb-6">
            <button
              type="button"
              className={`flex-1 py-2 text-sm font-medium rounded-sm transition-colors ${targetMode === 'TEAM' ? 'bg-white shadow-sm text-brand-600' : 'text-slate-500 hover:text-slate-700'}`}
              onClick={() => setTargetMode('TEAM')}
            >
              Team Target Builder
            </button>
            <button
              type="button"
              className={`flex-1 py-2 text-sm font-medium rounded-sm transition-colors ${targetMode === 'INDIVIDUAL' ? 'bg-white shadow-sm text-brand-600' : 'text-slate-500 hover:text-slate-700'}`}
              onClick={() => setTargetMode('INDIVIDUAL')}
            >
              Individual Config
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6 max-h-[60vh] overflow-y-auto px-1 custom-scrollbar">
            {targetMode === 'TEAM' ? (
              <>
                <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                  <p className="text-sm font-medium text-slate-800">Overall Team Target</p>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <label className="text-sm text-slate-700">AED
                      <Input type="number" step="0.01" min="0" placeholder="e.g. 400000" value={teamVal} onChange={e => setTeamVal(e.target.value)} />
                    </label>
                    <label className="text-sm text-slate-700">INR
                      <Input type="number" step="0.01" min="0" placeholder="No INR target" value={teamValInr} onChange={e => setTeamValInr(e.target.value)} />
                    </label>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-sm font-medium">Allocate to Salespersons (Optional)</label>
                    <Button type="button" variant="outline" size="sm" onClick={handleAddAllocation} className="h-8 flex items-center gap-1">
                      <Plus className="w-4 h-4" /> Add Person
                    </Button>
                  </div>
                  
                  {allocations.length === 0 && (
                    <div className="text-center py-6 border border-dashed rounded-md text-sm text-slate-500">
                      No individual allocations yet.
                    </div>
                  )}

                  <div className="space-y-3">
                    {allocations.map((alloc, i) => {
                      const availableEmployees = activeSalesEmployees.filter(
                        e => e.userId === alloc.userId || !allocations.some(a => a.userId === e.userId)
                      );
                      
                      return (
                      <div key={i} className="flex gap-2 items-center bg-white border p-2 rounded-md">
                        <div className="flex-1">
                          <Select value={alloc.userId} onChange={e => handleAllocationChange(i, 'userId', e.target.value)} required>
                            <option value="">-- Select --</option>
                            {availableEmployees.map(e => (
                              <option key={e.id} value={e.userId}>{e.firstName} {e.lastName}</option>
                            ))}
                          </Select>
                        </div>
                        <div className="w-1/4">
                          <Input type="number" step="0.01" min="0" placeholder="AED" aria-label="AED target" value={alloc.targetValue} onChange={e => handleAllocationChange(i, 'targetValue', e.target.value)} />
                        </div>
                        <div className="w-1/4">
                          <Input type="number" step="0.01" min="0" placeholder="INR" aria-label="INR target" value={alloc.targetValueInr} onChange={e => handleAllocationChange(i, 'targetValueInr', e.target.value)} />
                        </div>
                        <Button type="button" variant="ghost" className="text-rose-500 p-2 h-auto" onClick={() => handleRemoveAllocation(i)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    )})}
                  </div>
                </div>

                <div className="bg-brand-50 p-4 rounded-lg border border-brand-100 flex justify-between items-center">
                  <span className="text-sm font-medium text-brand-800">Lead&apos;s Unallocated Gap:</span>
                  <span className="text-right font-bold text-lg text-brand-700">
                    {limits.length === 0 && targetMoney('AED', 0)}
                    {limits.map((l) => <span key={l.currency} className="block">{targetMoney(l.currency, l.left)}</span>)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="text-sm font-medium">Counsellor</label>
                  <Select required value={indUserId} onChange={e => setIndUserId(e.target.value)}>
                    <option value="">-- Select --</option>
                    {activeSalesEmployees.map(e => (
                      <option key={e.id} value={e.userId}>{e.firstName} {e.lastName}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="text-sm font-medium">Target Type</label>
                  <Select value={indType} onChange={e => setIndType(e.target.value)}>
                    <option value="CONVERSION_PERCENTAGE">Conversion Rate (%)</option>
                    <option value="REVENUE_AED">Revenue (AED and INR)</option>
                  </Select>
                </div>
                {indType === 'REVENUE_AED' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-sm font-medium">AED target
                      <Input type="number" step="0.01" min="0" placeholder="No AED target" value={indValue} onChange={e => setIndValue(e.target.value)} />
                    </label>
                    <label className="text-sm font-medium">INR target
                      <Input type="number" step="0.01" min="0" placeholder="No INR target" value={indValueInr} onChange={e => setIndValueInr(e.target.value)} />
                    </label>
                  </div>
                ) : (
                  <label className="block text-sm font-medium">Target (%)
                    <Input required type="number" step="0.01" min="0" value={indValue} onChange={e => setIndValue(e.target.value)} />
                  </label>
                )}
                {limits.length > 0 && !limitError && (
                  <p className="text-sm text-slate-600">Left in the team target: {limits.map((l) => targetMoney(l.currency, l.left)).join(', ')}</p>
                )}
              </>
            )}

            {limitError && <p role="alert" className="text-sm font-medium text-rose-700">{limitError}</p>}

            <div className="flex justify-end gap-2 pt-4 border-t sticky bottom-0 bg-white">
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!!limitError}>Save Targets</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/** An empty box for "no target", so 0 is never shown as one. */
const filled = (value: unknown) => (Number(value ?? 0) > 0 ? String(value) : '');

const typed = (aed: unknown, inr: unknown): Money => ({ aed: Number(aed) || 0, inr: Number(inr) || 0 });

/** Money targets already saved for people who are not in the form. */
const savedFor = (targets: any[], exceptUserIds: string[]): Money[] =>
  targets.filter((t) => t.targetType === 'REVENUE_AED' && !exceptUserIds.includes(t.userId)).map((t) => typed(t.targetValue, t.targetValueInr));

/** Server Actions return a refusal instead of throwing it, so the reason reaches the user. */
async function saved(action: Promise<ActionResult<unknown>>) {
  const result = await action;
  if (!result.ok) throw new Error(result.message);
}

/** One line per currency of a money target, or one line for a percentage target. */
function lines(target: any, actual: unknown, inr: any, progress: unknown) {
  if (target.targetType !== 'REVENUE_AED') {
    const [goal, reached] = [Number(target.targetValue), Number(actual ?? 0)];
    return [{ key: 'percent', type: 'Conversion Rate', target: `${goal}%`, actual: `${reached.toFixed(2)}%`, gap: reached >= goal ? null : `${(goal - reached).toFixed(2)}%`, progress: Number(progress ?? 0) }];
  }
  return moneyParts({ targetValue: target.targetValue, actual, inr }).map((p) => ({
    key: p.currency,
    type: `Revenue (${p.currency})`,
    target: targetMoney(p.currency, p.target),
    actual: targetMoney(p.currency, p.actual),
    gap: p.actual >= p.target ? null : targetMoney(p.currency, p.target - p.actual),
    progress: p.progress,
  }));
}

function teamParts(data: any) {
  const parts = [];
  if (Number(data.teamTarget.targetValue) > 0) {
    parts.push({ currency: 'AED', target: Number(data.teamTarget.targetValue), actual: data.teamActual ?? 0, allocated: data.totalAllocated ?? 0, unallocated: data.unallocated ?? 0, progress: data.teamProgress ?? 0 });
  }
  if (data.inr) parts.push({ currency: 'INR', ...data.inr });
  return parts;
}
