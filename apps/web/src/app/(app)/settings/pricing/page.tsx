"use client";

import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { usePermissions } from '@/components/providers/AuthProvider';
import { getReferenceDataAction } from '../../leads/actions';
import {
  createExceptionalRateAction,
  createPricingSlabAction,
  getExceptionalRatesAction,
  getFinanceSettingAction,
  getPricingSlabsAction,
  updateExceptionalRateStatusAction,
  updatePricingSlabAction,
  updatePricingSlabStatusAction,
  upsertFinanceSettingAction,
} from '../actions';
import { Modal } from '@/components/ui/Modal';
import { formatSlabGradeRange, gradeIdForSortOrder, slabSortOrdersForGrades } from './grade-range';
import { plainError } from '@/lib/errors/plain-error';
import { showError } from '@/lib/errors/notify';

type Currency = 'AED' | 'INR';

export default function PricingSettingsPage() {
  const { hasPermission } = usePermissions();

  // AED and INR are two separate price lists. Nothing is converted.
  const [currency, setCurrency] = React.useState<Currency>('AED');
  const [allSlabs, setSlabs] = React.useState<any[]>([]);
  const [allExceptionalRates, setExceptionalRates] = React.useState<any[]>([]);
  const [financeSettings, setFinanceSettings] = React.useState<Record<Currency, any>>({ AED: null, INR: null });
  const slabs = allSlabs.filter((s) => (s.currency ?? 'AED') === currency);
  const exceptionalRates = allExceptionalRates.filter((r) => (r.currency ?? 'AED') === currency);

  const [subjects, setSubjects] = React.useState<any[]>([]);
  const [curriculums, setCurriculums] = React.useState<any[]>([]);
  const [grades, setGrades] = React.useState<any[]>([]);
  const [editingSlab, setEditingSlab] = React.useState<any>(null);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [isSlabModalOpen, setIsSlabModalOpen] = React.useState(false);
  const [isExModalOpen, setIsExModalOpen] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [slabsRes, exRes, financeAed, financeInr, subRes, curRes, gradeRes] = await Promise.all([
        getPricingSlabsAction(),
        getExceptionalRatesAction(),
        getFinanceSettingAction('AED'),
        getFinanceSettingAction('INR'),
        getReferenceDataAction('subjects'),
        getReferenceDataAction('curricula'),
        getReferenceDataAction('grades'),
      ]);

      setSlabs(Array.isArray(slabsRes) ? slabsRes : []);
      setExceptionalRates(Array.isArray(exRes) ? exRes : []);
      setFinanceSettings({ AED: financeAed, INR: financeInr });
      setSubjects(subRes?.data || subRes || []);
      setCurriculums(curRes?.data || curRes || []);
      setGrades(gradeRes?.data || gradeRes || []);
      setError(null);
    } catch (e: any) {
      setError(plainError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleSlab = async (id: string, current: boolean) => {
    try {
      await updatePricingSlabStatusAction(id, !current);
      loadData();
    } catch (e) { showError(e, 'Could not change this price slab.'); }
  };

  const toggleEx = async (id: string, current: boolean) => {
    try {
      await updateExceptionalRateStatusAction(id, !current);
      loadData();
    } catch (e) { showError(e, 'Could not change this special rate.'); }
  };

  if (loading && allSlabs.length === 0) return <div className="p-8 text-center">Loading pricing configuration...</div>;
  if (!hasPermission('pricing.manage')) return <div className="p-8 text-center text-red-500">You do not have permission to manage pricing.</div>;

  return (
    <div className="max-w-7xl mx-auto space-y-6 p-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pricing Settings</h1>
        </div>
        <div role="group" aria-label="Currency" className="ml-4 inline-flex shrink-0 rounded-md border border-slate-300 p-0.5">
          {(['AED', 'INR'] as const).map((c) => (
            <button key={c} type="button" aria-pressed={currency === c} onClick={() => setCurrency(c)} className={`min-h-[40px] rounded px-4 text-sm font-medium ${currency === c ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{c}</button>
          ))}
        </div>
      </div>

      {error && <div className="p-4 bg-red-50 text-red-600 rounded-md">{error}</div>}

      <FinanceSettingsCard key={currency} currency={currency} setting={financeSettings[currency]} onSuccess={loadData} />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
          <div className="space-y-1">
            <CardTitle>General Pricing Slabs</CardTitle>
          </div>
          <Button onClick={() => { setEditingSlab(null); setIsSlabModalOpen(true); }} size="sm" className="shrink-0">Add Slab</Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 font-medium border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Curriculum</th>
                  <th className="px-4 py-3">Grade Range</th>
                  <th className="px-4 py-3">Hourly Rate ({currency})</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {slabs.map((slab) => (
                  <tr key={slab.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">{slab.curriculum?.name || slab.curriculumId}</td>
                    <td className="px-4 py-3">{formatSlabGradeRange(grades, slab.gradeFrom, slab.gradeTo)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{slab.hourlyRate}</td>
                    <td className="px-4 py-3">
                      <Badge variant={slab.isActive ? 'success' : 'default'}>
                        {slab.isActive ? 'ACTIVE' : 'INACTIVE'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => { setEditingSlab(slab); setIsSlabModalOpen(true); }}>
                          Edit
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => toggleSlab(slab.id, slab.isActive)}>
                          {slab.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {slabs.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No {currency} slabs configured.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
          <div className="space-y-1">
            <CardTitle>Exceptional Subject Rates</CardTitle>
          </div>
          <Button onClick={() => setIsExModalOpen(true)} size="sm" className="shrink-0">Add Exceptional Rate</Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 font-medium border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Grade</th>
                  <th className="px-4 py-3">Hourly Rate ({currency})</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...exceptionalRates]
                  .sort((a, b) => (a.subject?.name || '').localeCompare(b.subject?.name || '') || (a.grade?.sortOrder ?? -1) - (b.grade?.sortOrder ?? -1))
                  .map((rate) => (
                  <tr key={rate.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">{rate.subject?.name || rate.subjectId}</td>
                    <td className="px-4 py-3">{rate.grade?.name || 'All grades'}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{rate.hourlyRate}</td>
                    <td className="px-4 py-3">
                      <Badge variant={rate.isActive ? 'success' : 'default'}>
                        {rate.isActive ? 'ACTIVE' : 'INACTIVE'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="outline" size="sm" onClick={() => toggleEx(rate.id, rate.isActive)}>
                        {rate.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </td>
                  </tr>
                ))}
                {exceptionalRates.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No {currency} exceptional rates configured.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <AddSlabModal
        isOpen={isSlabModalOpen}
        onClose={() => { setIsSlabModalOpen(false); setEditingSlab(null); }}
        onSuccess={loadData}
        curriculums={curriculums}
        grades={grades}
        slab={editingSlab}
        currency={currency}
      />

      <AddExceptionalModal
        isOpen={isExModalOpen}
        onClose={() => setIsExModalOpen(false)}
        onSuccess={loadData}
        subjects={subjects}
        grades={grades}
        currency={currency}
      />
    </div>
  );
}

function FinanceSettingsCard({ setting, currency, onSuccess }: { setting: any; currency: Currency; onSuccess: () => void }) {
  const [registrationFee, setRegistrationFee] = React.useState(setting?.registrationFee ?? '');
  const [accountHolderName, setAccountHolderName] = React.useState(setting?.accountHolderName ?? '');
  const [bankName, setBankName] = React.useState(setting?.bankName ?? '');
  const [accountNumber, setAccountNumber] = React.useState(setting?.accountNumber ?? '');
  const [iban, setIban] = React.useState(setting?.iban ?? '');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    setRegistrationFee(setting?.registrationFee ?? '');
    setAccountHolderName(setting?.accountHolderName ?? '');
    setBankName(setting?.bankName ?? '');
    setAccountNumber(setting?.accountNumber ?? '');
    setIban(setting?.iban ?? '');
  }, [setting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await upsertFinanceSettingAction({
        registrationFee: Number(registrationFee),
        accountHolderName,
        bankName,
        accountNumber,
        iban,
        currency,
      });
      onSuccess();
    } catch (err: any) {
      setError(plainError(err, 'Could not save finance settings.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Quotation Account Details</CardTitle>
      </CardHeader>
      <CardContent>
        {error && <div className="text-red-500 text-sm mb-3">{error}</div>}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Registration Fee ({currency}) *</label>
            <input type="number" required min="0" step="0.01" value={registrationFee} onChange={(e) => setRegistrationFee(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Currency</label>
            <input value={currency} disabled className="w-full p-2 border rounded-md bg-slate-50" />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Account Holder Name *</label>
            <input required value={accountHolderName} onChange={(e) => setAccountHolderName(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Bank Name *</label>
            <input required value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Account Number *</label>
            <input required value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">{currency === 'INR' ? 'IFSC Code' : 'IBAN'} *</label>
            <input required value={iban} onChange={(e) => setIban(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" disabled={loading}>{loading ? 'Saving...' : 'Save Account Details'}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function AddSlabModal({ isOpen, onClose, onSuccess, curriculums, grades, slab, currency }: any) {
  const [curriculumId, setCurriculumId] = React.useState('');
  const [gradeFromId, setGradeFromId] = React.useState('');
  const [gradeToId, setGradeToId] = React.useState('');
  const [hourlyRate, setHourlyRate] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!isOpen) return;
    setCurriculumId(slab?.curriculumId || '');
    setGradeFromId(slab ? gradeIdForSortOrder(grades, slab.gradeFrom) : '');
    setGradeToId(slab ? gradeIdForSortOrder(grades, slab.gradeTo) : '');
    setHourlyRate(slab?.hourlyRate ?? '');
    setError('');
  }, [isOpen, slab, grades]);

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const range = slabSortOrdersForGrades(grades, gradeFromId, gradeToId);
      const payload = {
        curriculumId,
        gradeFrom: range.gradeFrom,
        gradeTo: range.gradeTo,
        hourlyRate: Number(hourlyRate),
      };
      if (slab?.id) {
        await updatePricingSlabAction(slab.id, payload);
      } else {
        await createPricingSlabAction({ ...payload, currency });
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(plainError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <h2 className="text-lg font-bold text-slate-900 mb-2">{slab ? 'Edit General Pricing Slab' : 'Add General Pricing Slab'}</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="text-red-500 text-sm">{error}</div>}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Curriculum *</label>
          <Select value={curriculumId} onChange={(e) => setCurriculumId(e.target.value)} required>
            <option value="">Select Curriculum</option>
            {curriculums.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="flex-1">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Grade From *</label>
            <Select value={gradeFromId} onChange={(e) => setGradeFromId(e.target.value)} required>
              <option value="">Select Grade</option>
              {grades.map((grade: any) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
            </Select>
          </div>
          <div className="flex-1">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Grade To *</label>
            <Select value={gradeToId} onChange={(e) => setGradeToId(e.target.value)} required>
              <option value="">Select Grade</option>
              {grades.map((grade: any) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
            </Select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Hourly Rate ({currency}) *</label>
          <input type="number" required min="1" step="0.01" value={hourlyRate} onChange={(e) => setHourlyRate(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder={currency === 'INR' ? '250.00' : '11.00'} />
        </div>
        <div className="flex justify-end gap-2 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{slab ? 'Save Changes' : 'Save Slab'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function AddExceptionalModal({ isOpen, onClose, onSuccess, subjects, grades, currency }: any) {
  const [subjectId, setSubjectId] = React.useState('');
  // gradeId '' means "All grades".
  const [rows, setRows] = React.useState<{ gradeId: string; hourlyRate: string }[]>([{ gradeId: '', hourlyRate: '' }]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!isOpen) return;
    setSubjectId('');
    setRows([{ gradeId: '', hourlyRate: '' }]);
    setError('');
  }, [isOpen]);

  const updateRow = (i: number, patch: Partial<{ gradeId: string; hourlyRate: string }>) =>
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const gradeName = (id: string) => (id ? grades.find((g: any) => g.id === id)?.name ?? id : 'All grades');

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (new Set(rows.map((r) => r.gradeId)).size !== rows.length) {
        throw new Error('Each grade can only be listed once.');
      }
      // Saved one by one; stop at the first failure and report which grades were already saved.
      const saved: string[] = [];
      for (const row of rows) {
        try {
          await createExceptionalRateAction({
            subjectId,
            ...(row.gradeId ? { gradeId: row.gradeId } : {}),
            hourlyRate: Number(row.hourlyRate),
            currency,
          });
          saved.push(gradeName(row.gradeId));
        } catch (err: any) {
          if (saved.length) onSuccess();
          const done = saved.length ? ` Already saved: ${saved.join(', ')}.` : '';
          throw new Error(`${gradeName(row.gradeId)}: ${plainError(err)}${done}`);
        }
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(plainError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <h2 className="text-lg font-bold text-slate-900 mb-2">Add Exceptional Subject Rate</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="text-red-500 text-sm">{error}</div>}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Subject *</label>
          <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
            <option value="">Select Subject</option>
            {subjects.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">Grades and hourly rates ({currency}) *</label>
            <button type="button" className="text-sm text-brand-600 font-medium" onClick={() => setRows((p) => [...p, { gradeId: grades[0]?.id ?? '', hourlyRate: '' }])}>
              + Add another grade
            </button>
          </div>
          {rows.map((row, i) => (
            <div key={i} className="flex gap-2 items-center">
              <div className="flex-1">
                <Select value={row.gradeId} onChange={(e) => updateRow(i, { gradeId: e.target.value })}>
                  <option value="">All grades</option>
                  {grades.map((grade: any) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
                </Select>
              </div>
              <input type="number" required min="1" step="0.01" placeholder="Rate" value={row.hourlyRate} onChange={(e) => updateRow(i, { hourlyRate: e.target.value })} className="w-28 p-2.5 border border-slate-300 rounded-lg bg-white text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
              {rows.length > 1 && (
                <button type="button" aria-label="Remove grade" className="text-slate-400 hover:text-red-600 px-1" onClick={() => setRows((p) => p.filter((_, idx) => idx !== i))}>x</button>
              )}
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>Save Rate</Button>
        </div>
      </form>
    </Modal>
  );
}
