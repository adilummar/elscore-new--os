"use client";

import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { AgreedHoursInput } from '@/components/AgreedHoursInput';
import { HoursPeriod, periodOf, toAgreed, toMonthly } from '@/lib/agreed-hours';
import { usePermissions } from '@/components/providers/AuthProvider';
import { editQuotationAction, knownRatesAction, previewQuotationAction, generateQuotationAction } from '../../actions';
import { useDebounce } from '@/hooks/use-debounce';
import { OFFER_DURATION_LABELS, familyOffers, startingOffers, type KnownRates, type OfferDuration } from '@/lib/leads/agreed-rates';
import { fmtIstDate } from '@/lib/time';
import { plainError } from '@/lib/errors/plain-error';

export function GenerateQuotationDialog({
  student,
  lead,
  quotation,
  isOpen,
  onClose,
  onSuccess,
  onEditRequirement,
}: {
  student: any;
  lead: any;
  /** Change this quotation in place of making a new one. */
  quotation?: any;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (quotationId: string) => void;
  /** No longer used: subjects are added on the student record, not in the builder. */
  onAddRequirement?: () => void;
  /** Leave out where subjects cannot be changed here (Mentoring: the hours are verified by the Mentor). */
  onEditRequirement?: (req: any) => void;
}) {
  const { hasPermission } = usePermissions();
  const isHead = hasPermission('lead.reassign');
  const offered: any[] = (quotation?.lineItems ?? []).filter((l: any) => Number(l.appliedOfferHourlyRate) > 0);
  const allOffer = Number(quotation?.offerHourlyRate) > 0;
  const [loading, setLoading] = React.useState(false);
  const [fetchingPreview, setFetchingPreview] = React.useState(true);
  const [offerRateInput, setOfferRateInput] = React.useState<string>(allOffer ? String(Number(quotation.offerHourlyRate)) : '');
  const [quotationNotes, setQuotationNotes] = React.useState<string>(quotation?.quotationNotes ?? '');
  // The hours as agreed with the parent, and how often they repeat. The API is sent the month they come to.
  const [subjectHours, setSubjectHours] = React.useState<Record<string, string>>({});
  const [subjectPeriods, setSubjectPeriods] = React.useState<Record<string, HoursPeriod>>({});
  // Each currency has its own price list, registration fee and bank account.
  const [currency, setCurrency] = React.useState<'AED' | 'INR'>(quotation?.currency ?? 'AED');
  // Special offer: none, one rate for all subjects, or a rate per subject.
  const [offerMode, setOfferMode] = React.useState<'none' | 'all' | 'subject'>(allOffer ? 'all' : offered.length > 0 ? 'subject' : 'none');
  const [subjectOffers, setSubjectOffers] = React.useState<Record<string, string>>(() =>
    allOffer ? {} : Object.fromEntries(offered.map((l) => [l.subjectId, String(Number(l.appliedOfferHourlyRate))])),
  );
  // Staff only: what the family was quoted before, how long a new offer lasts, and why it is given.
  const [rates, setRates] = React.useState<KnownRates | null>(null);
  const [ratesError, setRatesError] = React.useState<string | null>(null);
  const [offerDuration, setOfferDuration] = React.useState<OfferDuration | ''>(() => {
    const chosen = offered.map((l) => l.offerDuration).filter(Boolean);
    return chosen.includes('ONCE') ? 'ONCE' : (chosen[0] ?? '');
  });
  const [offerReason, setOfferReason] = React.useState<string>(quotation?.offerReason ?? '');
  // A second child of the family: the Sales Head may leave the registration fee out, with a reason.
  const [removeFee, setRemoveFee] = React.useState(isHead && !!quotation?.feeRemovedReason);
  const [feeReason, setFeeReason] = React.useState<string>(quotation?.feeRemovedReason ?? '');
  // Subjects the parent does not want. Left out of this quotation only; the student record keeps them.
  const requirements: any[] = student?.requirements ?? [];
  const [excluded, setExcluded] = React.useState<string[]>(() =>
    quotation ? requirements.map((r) => r.subjectId).filter((id) => !quotation.lineItems?.some((l: any) => l.subjectId === id)) : [],
  );
  const included = requirements.filter((r) => !excluded.includes(r.subjectId));
  
  React.useEffect(() => {
    if (student?.requirements) {
      const initial: Record<string, string> = {};
      const periods: Record<string, HoursPeriod> = {};
      student.requirements.forEach((r: any) => {
        // The hours this quotation was made with; the subject's own hours may have changed since.
        const quoted = quotation?.lineItems?.find((l: any) => l.subjectId === r.subjectId)?.monthlyHours;
        periods[r.subjectId] = r.monthlyHours ? periodOf(r.hoursPeriod) : 'WEEKLY';
        initial[r.subjectId] = String(toAgreed(quoted ?? r.monthlyHours, periods[r.subjectId]) ?? '');
      });
      setSubjectHours(initial);
      setSubjectPeriods(periods);
    }
  }, [student, quotation]);

  const studentId: string | undefined = student?.id;
  const editingId: string | undefined = quotation?.id;
  React.useEffect(() => {
    if (!isOpen || !studentId) return;
    let live = true;
    setRates(null);
    setRatesError(null);
    knownRatesAction(studentId, currency, editingId).then((res) => {
      if (!live) return;
      if (!res.ok) {
        setRatesError(res.error);
        return;
      }
      setRates(res.data);
      // An agreed rate goes on by itself. An edited quotation keeps what it says, unless its currency was switched.
      if (editingId && currency === quotation?.currency) return;
      const start = startingOffers(res.data, requirements.map((r) => r.subjectId));
      if (Object.keys(start).length === 0) return;
      setOfferMode('subject');
      setSubjectOffers((typed) => ({ ...start, ...typed }));
    }).catch((e) => { if (live) setRatesError(plainError(e, 'Could not load the earlier rates.')); });
    return () => { live = false; };
    // Once per student and currency: the offers typed since must stay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, studentId, currency, editingId]);

  const applyEarlierRate = (subjectId: string, rate: number) => {
    setOfferMode('subject');
    setSubjectOffers((prev) => ({ ...prev, [subjectId]: String(rate) }));
  };

  const debouncedOfferRate = useDebounce(offerRateInput, 500);
  const debouncedNotes = useDebounce(quotationNotes, 500);
  const debouncedSubjectHours = useDebounce(subjectHours, 500);
  const debouncedSubjectOffers = useDebounce(subjectOffers, 500);

  // What goes to the API for each subject: hours, plus its own offer rate in per-subject mode.
  const buildSubjectList = (hoursMap: Record<string, string>, offersMap: Record<string, string>) =>
    Object.entries(hoursMap)
      .filter(([subjectId, val]) => val && Number(val) > 0 && !excluded.includes(subjectId))
      .map(([subjectId, val]) => {
        const offer = Number(offersMap[subjectId]);
        const hoursPeriod = subjectPeriods[subjectId] ?? 'MONTHLY';
        const hours = { subjectId, monthlyHours: toMonthly(Number(val), hoursPeriod), hoursPeriod };
        return offerMode === 'subject' && offer > 0 ? { ...hours, offerHourlyRate: offer } : hours;
      });
  const allSubjectsRate = (value: string) => (offerMode === 'all' && value ? Number(value) : undefined);
  
  const [previewData, setPreviewData] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  // Subjects still without agreed hours. Until every subject has them there is
  // no price to show, so ask for the hours instead of showing a server error.
  const subjectsMissingHours: string[] = included
    .filter((r: any) => !(Number(debouncedSubjectHours[r.subjectId]) > 0))
    .map((r: any) => r.subject?.name || 'a subject');
  const hoursComplete = subjectsMissingHours.length === 0;

  React.useEffect(() => {
    if (isOpen && student && !hoursComplete) {
      setPreviewData(null);
      setError(null);
      setFetchingPreview(false);
      return;
    }
    if (isOpen && student) {
      fetchPreview(
        student.id,
        offerMode === 'all' && debouncedOfferRate ? Number(debouncedOfferRate) : undefined,
        debouncedNotes,
        debouncedSubjectHours,
      );
    }
  // fetchPreview reads the same debounced inputs listed here; it is not memoised, so leave it out.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, student, debouncedOfferRate, debouncedNotes, debouncedSubjectHours, subjectPeriods, debouncedSubjectOffers, offerMode, hoursComplete, removeFee, excluded, currency]);

  // Only the newest answer counts: subjects can be removed faster than prices come back.
  const latestPreview = React.useRef(0);
  const fetchPreview = async (
    studentId: string,
    offerRate?: number,
    notes?: string,
    hoursMap?: Record<string, string>,
  ) => {
    const request = ++latestPreview.current;
    setFetchingPreview(true);
    setError(null);
    try {
      const subjectHoursList = hoursMap ? buildSubjectList(hoursMap, debouncedSubjectOffers) : undefined;

      const res = await previewQuotationAction(studentId, offerRate, notes, subjectHoursList, removeFee, excluded, currency, editingId);
      if (request !== latestPreview.current) return;
      if (res.error) {
        setError(res.error);
        setPreviewData(null);
      } else {
        setPreviewData(res.data);
      }
    } catch (err: any) {
      if (request !== latestPreview.current) return;
      setError(plainError(err, 'Could not calculate the price.'));
      setPreviewData(null);
    } finally {
      if (request === latestPreview.current) setFetchingPreview(false);
    }
  };

  const rateChanges: string[] = previewData?.changedFrom ?? [];
  const needsReason = !!previewData?.newOffer || rateChanges.length > 0;

  const handleGenerate = async () => {
    if (removeFee && !feeReason.trim()) {
      setError('Say why the registration fee is removed.');
      return;
    }
    if (previewData?.newOffer && !offerDuration) {
      setError('Choose how long the offer lasts.');
      return;
    }
    if (needsReason && !offerReason.trim()) {
      setError(rateChanges.length > 0 ? 'Say why the rate changes.' : 'Say why this offer is given.');
      return;
    }
    const offer = {
      ...(previewData?.newOffer && offerDuration ? { offerDuration } : {}),
      ...(needsReason ? { offerReason: offerReason.trim() } : {}),
    };
    setLoading(true);
    setError(null);
    try {
      const rate = allSubjectsRate(offerRateInput);
      const subjectHoursList = buildSubjectList(subjectHours, subjectOffers);

      if (quotation) {
        const saved = await editQuotationAction(
          quotation.id,
          quotation.updatedAt,
          { studentId: student.id, currency, offerHourlyRate: rate, quotationNotes, subjectHours: subjectHoursList, ...(excluded.length ? { excludedSubjectIds: excluded } : {}), ...(removeFee ? { removeFee: true, feeRemovedReason: feeReason.trim() } : {}), ...offer },
          lead?.id ?? quotation.leadId,
        );
        if (saved.ok) onSuccess(quotation.id);
        else setError(saved.error);
        return;
      }

      const res = await generateQuotationAction(student.id, rate, quotationNotes, subjectHoursList, removeFee ? feeReason.trim() : undefined, excluded, currency, offer);
      if (res.error) {
        setError(res.error);
      } else if (res.data && res.data.id) {
        onSuccess(res.data.id);
      }
    } catch (err: any) {
      setError(plainError(err, 'Could not make the quotation.'));
    } finally {
      setLoading(false);
    }
  };

  // An offer typed in one currency means nothing in the other.
  const chooseCurrency = (next: 'AED' | 'INR') => {
    if (next === currency) return;
    setCurrency(next);
    setPreviewData(null);
    setOfferRateInput('');
    setSubjectOffers({});
  };

  const parentName = [lead?.firstName, lead?.lastName].filter(Boolean).join(' ').trim() || 'Unavailable';
  const parentPhone = lead?.primaryPhone || 'Unavailable';
  // Before the price preview answers (or if it fails), show what is on file:
  // the student record first, then the subjects when they all agree.
  const onFile = (pick: (r: any) => string | undefined) => {
    const names = Array.from(new Set(included.map(pick).filter(Boolean)));
    return names.length === 1 ? (names[0] as string) : null;
  };
  const curriculumName = previewData?.curriculumName || student?.curriculum?.name || onFile((r) => r.curriculum?.name);
  const gradeName = previewData?.gradeName || student?.grade?.name || onFile((r) => r.grade?.name);

  const getSourceLabel = (source: string) => {
    if (source === 'SLAB') return 'General Pricing Slab';
    if (source === 'EXCEPTIONAL_SUBJECT') return 'Exceptional Subject Rate';
    return source;
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl">
      <div className="flex justify-between items-start mb-6 border-b border-slate-200 pb-4">
        <h2 className="text-2xl font-bold text-slate-900">{quotation ? `Edit ${quotation.quotationNumber}` : 'Quotation Builder'}</h2>
        <div role="group" aria-label="Currency" className="mr-8 inline-flex shrink-0 rounded-md border border-slate-300 p-0.5">
          {(['AED', 'INR'] as const).map((c) => (
            <button key={c} type="button" aria-pressed={currency === c} disabled={loading} onClick={() => chooseCurrency(c)} className={`min-h-[40px] rounded px-4 text-sm font-medium ${currency === c ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{c}</button>
          ))}
        </div>
      </div>

      {error && <div className="mb-4 p-4 bg-red-50 text-red-700 border border-red-200 rounded-md text-sm" role="alert">{error}</div>}
      {!error && !hoursComplete && (
        <div className="mb-4 p-3 bg-amber-50 text-amber-800 border border-amber-200 rounded-md text-sm">
          Enter the agreed hours for {subjectsMissingHours.join(', ')} to see the price.
        </div>
      )}

      {!error && previewData?.overTimetable?.length > 0 && (
        <div role="status" className="mb-4 p-3 bg-amber-50 text-amber-800 border border-amber-200 rounded-md text-sm">
          The timetable has more {previewData.overTimetable.join(', ')} classes than these hours. You can still make the quotation.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          
          {/* Customer / Student Presentation */}
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">PREPARED FOR</h3>
              <p className="text-sm"><span className="font-medium text-slate-700">Parent/Guardian:</span> {parentName}</p>
              <p className="text-sm"><span className="font-medium text-slate-700">Phone:</span> {parentPhone}</p>
              <p className="text-sm"><span className="font-medium text-slate-700">Email:</span> {lead?.email || 'N/A'}</p>
            </div>
            
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">STUDENT</h3>
              <p className="text-sm"><span className="font-medium text-slate-700">Student:</span> {student?.firstName} {student?.lastName}</p>
              <p className="text-sm"><span className="font-medium text-slate-700">Curriculum:</span> {curriculumName || 'Not set'}</p>
              <p className="text-sm"><span className="font-medium text-slate-700">Grade:</span> {gradeName || 'Not set'}</p>
            </div>
          </div>

          {/* Subjects / Requirements */}
          <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden">
            <div className="bg-slate-50 p-4 border-b border-slate-200 flex justify-between items-center">
              <h3 className="font-semibold text-slate-800 uppercase tracking-wider text-sm">SUBJECTS / REQUIREMENTS</h3>
              <span className="text-xs text-slate-500">{included.length} of {requirements.length} selected</span>
            </div>
            
            <div className="p-4 space-y-4">
              {student?.requirements?.length > 0 ? (
                student.requirements.map((req: any) => {
                  const ticked = !excluded.includes(req.subjectId);
                  const lineItem = previewData?.lineItems?.find((item: any) => item.subjectId === req.subjectId);
                  
                  return (
                    <div key={req.id} className={`rounded-lg border px-4 ${ticked ? 'border-slate-100 bg-slate-50 py-3' : 'border-slate-200 bg-white py-1'}`}>
                      <div className={`flex justify-between items-center gap-2 ${ticked ? 'mb-3 border-b border-slate-200 pb-2' : ''}`}>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
                            <input
                              type="checkbox"
                              className="h-5 w-5 accent-emerald-600"
                              checked={ticked}
                              // A quotation keeps at least one subject.
                              disabled={ticked && included.length === 1}
                              onChange={() => setExcluded((prev) => (ticked ? [...prev, req.subjectId] : prev.filter((id) => id !== req.subjectId)))}
                            />
                            <span className="font-bold text-slate-900">{req.subject?.name}</span>
                          </label>
                          <Badge variant="info">{req.curriculum?.name || 'No Curr'}</Badge>
                          <Badge variant="info">{req.grade?.name || 'No Grade'}</Badge>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {ticked && onEditRequirement && <Button variant="ghost" size="sm" onClick={() => onEditRequirement(req)}>Edit</Button>}
                        </div>
                      </div>
                      
                      {ticked && (
                        <div className={`grid grid-cols-2 ${offerMode === 'subject' ? 'md:grid-cols-6' : 'md:grid-cols-5'} gap-4 mt-3 text-sm`}>
                          <div className="col-span-2">
                            <label htmlFor={`hours-${req.subjectId}`} className="block text-slate-500 text-xs mb-1 uppercase tracking-wider">Agreed Hours</label>
                            <AgreedHoursInput
                              id={`hours-${req.subjectId}`}
                              subject={req.subject?.name}
                              hours={subjectHours[req.subjectId] ?? ''}
                              period={subjectPeriods[req.subjectId] ?? 'WEEKLY'}
                              onHours={(val) => setSubjectHours((prev) => ({ ...prev, [req.subjectId]: val }))}
                              onPeriod={(val) => setSubjectPeriods((prev) => ({ ...prev, [req.subjectId]: val }))}
                            />
                          </div>
                          <div>
                            <p className="text-slate-500 text-xs mb-1 uppercase tracking-wider">Normal Hourly Rate</p>
                            <p className="font-semibold">
                              {lineItem ? `${currency} ${lineItem.originalHourlyRate}` : '-'}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500 text-xs mb-1 uppercase tracking-wider">Pricing Source</p>
                            <p className="font-semibold text-brand-600">
                              {lineItem ? getSourceLabel(lineItem.pricingSource) : '-'}
                            </p>
                          </div>
                          {offerMode === 'subject' && (
                            <div>
                              <label htmlFor={`offer-${req.subjectId}`} className="block text-slate-500 text-xs mb-1 uppercase tracking-wider">Offer Rate</label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  id={`offer-${req.subjectId}`}
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  className="w-24 p-1 border border-emerald-300 rounded text-sm font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                                  value={subjectOffers[req.subjectId] ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSubjectOffers((prev) => ({ ...prev, [req.subjectId]: val }));
                                  }}
                                  placeholder="No offer"
                                />
                                <span className="text-xs text-slate-500 font-medium">/hr</span>
                              </div>
                            </div>
                          )}
                          <div>
                            <p className="text-slate-500 text-xs mb-1 uppercase tracking-wider">Monthly Amount</p>
                            {lineItem && lineItem.offerMonthlyAmount !== null && lineItem.offerMonthlyAmount !== undefined ? (
                              <p className="font-semibold">
                                <span className="text-emerald-700">{currency} {lineItem.offerMonthlyAmount}</span>{' '}
                                <span className="text-xs text-slate-400 line-through">{currency} {lineItem.normalMonthlyAmount}</span>
                              </p>
                            ) : (
                              <p className="font-semibold text-brand-700">
                                {lineItem ? `${currency} ${lineItem.normalMonthlyAmount}` : '-'}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                      {ticked && rates && (
                        <EarlierRates rates={rates} subjectId={req.subjectId} currency={currency} normalRate={lineItem ? Number(lineItem.originalHourlyRate) : null} rate={lineItem ? Number(lineItem.appliedOfferHourlyRate ?? lineItem.originalHourlyRate) : null} onUse={(rate) => applyEarlierRate(req.subjectId, rate)} />
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-6 text-slate-500 italic text-sm">
                  No subjects on file. Add subjects on the student record first.
                </div>
              )}
            </div>
          </div>
          
          {/* Offer & Notes Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg shadow-sm p-4">
              <h3 className="font-semibold text-slate-800 mb-3">Special Offer</h3>
              <div role="radiogroup" aria-label="Special offer" className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg mb-3">
                {([
                  ['none', 'No offer'],
                  ['all', 'All subjects'],
                  ['subject', 'Per subject'],
                ] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={offerMode === mode}
                    onClick={() => setOfferMode(mode)}
                    className={`h-9 rounded-md text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${offerMode === mode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {offerMode === 'all' && (
                <div className="space-y-2">
                  <label htmlFor="offer-all" className="text-sm font-medium text-slate-700">Offer Hourly Rate ({currency})</label>
                  <input
                    id="offer-all"
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="w-full p-2 border border-slate-300 rounded-md text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none transition-all"
                    value={offerRateInput}
                    onChange={e => setOfferRateInput(e.target.value)}
                    placeholder="e.g. 50"
                  />
                  <p className="text-xs text-slate-500">It cannot be more than the lowest normal rate.</p>
                </div>
              )}
              {ratesError && <p role="alert" className="mt-2 text-xs text-red-700">{ratesError}</p>}
              {rateChanges.length > 0 && (
                <p role="status" className="mt-3 text-sm font-medium text-amber-800">Rate changes: {rateChanges.join('; ')}.{!isHead && ' The Sales Head must verify it.'}</p>
              )}
              {needsReason && (
                <div className="mt-3 space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3" data-testid="offer-team-only">
                  <p className="text-xs font-medium text-slate-600">Team only, not on the quotation</p>
                  {previewData?.newOffer && (
                    <fieldset>
                      <legend className="text-sm font-medium text-slate-700">How long does the offer last?</legend>
                      {(Object.keys(OFFER_DURATION_LABELS) as OfferDuration[]).map((d) => (
                        <label key={d} className="flex min-h-[36px] cursor-pointer items-center gap-2 text-sm text-slate-800">
                          <input type="radio" name="offer-duration" className="h-4 w-4 accent-brand-600" checked={offerDuration === d} onChange={() => setOfferDuration(d)} />
                          {OFFER_DURATION_LABELS[d]}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  <div>
                    <label htmlFor="offer-reason" className="text-sm font-medium text-slate-700">{rateChanges.length > 0 ? 'Why does the rate change?' : 'Why this offer?'}</label>
                    <textarea
                      id="offer-reason"
                      rows={2}
                      maxLength={500}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white p-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500"
                      value={offerReason}
                      onChange={(e) => setOfferReason(e.target.value)}
                      placeholder="e.g. More than 40 classes a month"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg shadow-sm p-4">
              <h3 className="font-semibold text-slate-800 mb-3">Customer Notes</h3>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Quotation Notes (the parent sees this)</label>
                <textarea
                  className="w-full h-[68px] p-2 border border-slate-300 rounded-md text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 outline-none transition-all"
                  value={quotationNotes}
                  onChange={e => setQuotationNotes(e.target.value)}
                  placeholder="Add notes to appear on the PDF..."
                />
              </div>
            </div>
          </div>
        </div>
        
        {/* Summary Sidebar */}
        <div className="lg:col-span-1">
          <div className="bg-slate-900 text-white rounded-lg shadow-sm p-5 sticky top-6">
            <h3 className="font-bold text-lg mb-4 text-slate-100 border-b border-slate-700 pb-2">Quotation Summary</h3>
            
            {fetchingPreview ? (
              <div className="py-8 text-center text-slate-400 text-sm animate-pulse">
                Calculating...
              </div>
            ) : previewData ? (
              <div className="space-y-4 text-sm">
                <div className="flex justify-between items-center">
                  <span className="text-slate-300">Normal Monthly Tuition</span>
                  <span className="font-semibold">{currency} {previewData.normalMonthlyTotal}</span>
                </div>
                
                {previewData.offerMonthlyTotal !== null && previewData.offerMonthlyTotal !== undefined && (
                  <>
                    {previewData.offerHourlyRate ? (
                      <div className="flex justify-between items-center text-green-400">
                        <span>Offer Hourly Rate</span>
                        <span className="font-semibold">{currency} {previewData.offerHourlyRate}/hour</span>
                      </div>
                    ) : (
                      <div className="flex justify-between items-start gap-3 text-green-400">
                        <span>Offer on</span>
                        <span className="font-semibold text-right">
                          {(previewData.lineItems ?? [])
                            .filter((l: any) => l.appliedOfferHourlyRate !== null && l.appliedOfferHourlyRate !== undefined)
                            .map((l: any) => `${l.subjectName} (${currency} ${l.appliedOfferHourlyRate}/hr)`)
                            .join(', ')}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between items-center text-green-400">
                      <span>Offer Monthly Tuition</span>
                      <span className="font-semibold">{currency} {previewData.offerMonthlyTotal}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-slate-700 pt-2 text-green-300">
                      <span>Savings Amount</span>
                      <span className="font-bold">{currency} {previewData.savingAmount}</span>
                    </div>
                    <div className="flex justify-between items-center text-green-300">
                      <span>Savings Percentage</span>
                      <span className="font-bold">{previewData.savingPercentage.toFixed(2)}%</span>
                    </div>
                  </>
                )}
                
                <div className="flex justify-between items-center border-t border-slate-700 pt-3">
                  <span className="text-slate-300">Registration Fee</span>
                  <span className="font-semibold">{Number(previewData.registrationFee) > 0 ? `${currency} ${previewData.registrationFee}` : removeFee ? 'Removed' : 'Not charged, already paid'}</span>
                </div>
                {previewData.canRemoveFee && (
                  <div className="space-y-2 rounded-md border border-slate-700 p-3">
                    <label className="flex items-start gap-2 text-slate-200">
                      <input type="checkbox" className="mt-0.5 h-4 w-4" checked={removeFee} onChange={(e) => setRemoveFee(e.target.checked)} />
                      <span>Remove the fee: another child of this family</span>
                    </label>
                    {removeFee && (
                      <div>
                        <label htmlFor="fee-reason" className="mb-1 block text-xs text-slate-300">Reason (not shown to the parent)</label>
                        <input
                          id="fee-reason"
                          value={feeReason}
                          maxLength={500}
                          onChange={(e) => setFeeReason(e.target.value)}
                          className="h-10 w-full rounded-md border border-slate-600 bg-slate-800 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                        />
                      </div>
                    )}
                  </div>
                )}
                
                <div className="flex justify-between items-center border-t border-slate-700 pt-4 mt-2">
                  <span className="font-bold text-base text-white">{Number(previewData.registrationFee) > 0 ? 'INITIAL AMOUNT DUE' : 'AMOUNT DUE'}</span>
                  <span className="font-bold text-xl text-brand-400">{currency} {previewData.totalAmountDue}</span>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-slate-400 text-sm">
                {student?.requirements?.length === 0
                  ? 'Add subjects to see summary.'
                  : !hoursComplete
                    ? 'Enter the agreed hours for every subject to see the price.'
                    : 'Price not available yet.'}
              </div>
            )}
            
            <div className="mt-8 space-y-3">
              <Button 
                className="w-full" 
                size="lg" 
                onClick={handleGenerate}
                disabled={loading || fetchingPreview} blockedReason={!fetchingPreview && (student?.requirements?.length === 0 ? 'Add a subject first.' : !previewData && 'The price is needed first.')}
              >
                {quotation ? (loading ? 'Saving...' : isHead ? 'Save and verify' : 'Send for verification') : loading ? 'Generating...' : 'Finalize & Generate'}
              </Button>
              <Button 
                variant="outline" 
                className="w-full text-slate-900 bg-white hover:bg-slate-100" 
                onClick={onClose}
                disabled={loading}
              >
                Cancel
              </Button>
            </div>
            
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** What this subject was quoted at before, and what the family has. Staff only. */
export function EarlierRates({ rates, subjectId, currency, normalRate, rate, onUse }: {
  rates: KnownRates;
  subjectId: string;
  currency: string;
  normalRate: number | null;
  rate: number | null;
  onUse: (rate: number) => void;
}) {
  const { agreed = null, last = null } = rates.subjects[subjectId] ?? {};
  const family = familyOffers(rates, subjectId);
  if (!agreed && !last && family.length === 0) return null;
  // An offer above today's normal rate is refused, so there is nothing to use.
  const use = (value: number, whose: string) =>
    normalRate !== null && value < normalRate && value !== rate && (
      <Button type="button" variant="outline" size="sm" className="h-8 px-2 text-xs" aria-label={`Use ${whose}, ${currency} ${value}`} onClick={() => onUse(value)}>Use this rate</Button>
    );
  const showLast = last && (!agreed || last.quotationNumber !== agreed.quotationNumber);
  return (
    <ul className="mt-3 space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-700" data-testid="earlier-rates">
      {agreed && (
        <li className="flex flex-wrap items-center gap-2">
          <span><span className="font-semibold text-slate-900">Agreed rate {currency} {agreed.rate}</span>, {agreed.quotationNumber}, {fmtIstDate(agreed.date)}{agreed.reason ? `. ${agreed.reason}` : ''}</span>
          {use(agreed.rate, 'the agreed rate')}
        </li>
      )}
      {showLast && (
        <li className="flex flex-wrap items-center gap-2">
          <span>Last rate {currency} {last.rate}{last.offered ? (last.duration === 'ONCE' ? ' (one-time offer)' : ' (offer)') : ''}, {last.quotationNumber}, {fmtIstDate(last.date)}</span>
          {use(last.rate, 'the last rate')}
        </li>
      )}
      {family.map((f) => (
        <li key={`${f.studentId}:${f.subjectId}`} className="flex flex-wrap items-center gap-2">
          <span>{f.studentName} pays {currency} {f.rate} for {f.subjectName}, {f.gradeName}{f.duration === 'ONCE' ? ' (one-time offer)' : ''}</span>
          {use(f.rate, `the rate of ${f.studentName}`)}
        </li>
      ))}
    </ul>
  );
}
