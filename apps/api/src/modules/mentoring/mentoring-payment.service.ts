import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { addDays } from '../tutor/tutor-calendar';

import { MentoringAccessService, MentoringScope } from './mentoring-access.service';
import { ClassView, MentoringClassService } from './mentoring-class.service';
import { localMomentOf } from './mentoring-sla';
import { MentoringSlaService } from './mentoring-sla.service';
import { BalanceState, PaidBalance, balanceAlerts, paidBalance } from './paid-balance';
import { PaymentFacts, PaymentSummary, QuotationPrice, collectionAsPayment, quotationPrice, rateFromQuotation, summarizePayment } from './student-payment';

/** How far back a class that was held but not verified is still looked for. */
const WAITING_LOOKBACK_DAYS = 45;
/** The balance needs the rest of this month; two weeks more gives the usual class length near the end of a month. */
const BALANCE_DAYS_AHEAD = 45;
const RANGE_DAYS = 31;
/** A class nobody reported or verified is still found this long after, for students without a bill. */
const HELD_LOOKBACK_DAYS = 180;
const ENTITY = 'MentoringActivation';
/** The class time has passed, and it is not settled yet. */
const WAITING_STATES: readonly string[] = ['AWAITING_TUTOR_UPDATE', 'AWAITING_MENTOR_VERIFICATION', 'RETURNED_FOR_CORRECTION'];

/** A class that took place, or whose time has passed with nobody saying it did not. */
export interface HeldClass { date: string; minutes: number; subjectId: string | null; verified: boolean }

interface ActivationRow { id: string; studentId: string; currentMentorUserId: string | null }

export interface StudentMoney {
  facts: PaymentFacts;
  summary: PaymentSummary;
  quotation: QuotationPrice | null;
  balance: PaidBalance;
}

/** A balance with what the page needs beside it: since when classes are stopped, or null while they are not. */
/** Whether classes really stop after the extra ones goes with the balance, so the screen never promises a stop that is switched off. */
export type BalanceView = PaidBalance & { stoppedSince: string | null; stopEnabled: boolean };

export interface BalanceRow extends BalanceView { activationId: string; studentName: string; studentCode: string | null; mentorName: string | null }

export interface BalanceSyncResult { alerts: number; stopped: number; resumed: number }

const URGENCY: Record<BalanceState, number> = { STOPPED: 0, PENDING: 1, LOW: 2, UNKNOWN: 3, OK: 4 };

/**
 * A student's payments read as class time: the numbers on the Payment tab, the paid class balance, the alerts sent to the Mentor, and the
 * stop after the extra classes. Nothing here changes a payment. The balance is always worked out from the records, never stored; the only
 * thing stored is when classes were stopped and when they started again, because that decides which classes were held.
 */
@Injectable()
export class MentoringPaymentService {
  private readonly logger = new Logger(MentoringPaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: MentoringAccessService,
    private readonly classes: MentoringClassService,
    private readonly sla: MentoringSlaService,
  ) {}

  private get db() {
    return this.prisma as unknown as PrismaTxClient;
  }

  async today(now: Date) {
    return localMomentOf(now, (await this.sla.workingNow(this.db, now)).timeZone).date;
  }

  /** Money, class time and balance for the given students, read in one pass. The caller has checked who may see them. */
  async money(rows: ReadonlyArray<{ id: string; studentId: string }>, now: Date, horizonEnd?: string): Promise<Map<string, StudentMoney>> {
    const out = new Map<string, StudentMoney>();
    if (rows.length === 0) return out;
    const today = await this.today(now);
    const end = horizonEnd ?? addDays(today, BALANCE_DAYS_AHEAD);
    const studentIds = [...new Set(rows.map((r) => r.studentId))];
    const ids = rows.map((r) => r.id);

    const [invoices, quotations, verified] = await Promise.all([
      this.db.invoice.findMany({
        where: { studentId: { in: studentIds }, status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERPAID'] } },
        // Money verified in the Finance module is stored as collections, not payments, so both are read.
        include: { lineItems: true, installments: true, payments: { include: { refunds: true } }, collections: { include: { refunds: { include: { expense: { select: { amountPaid: true } } } } } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.db.quotation.findMany({ where: { studentId: { in: studentIds }, status: 'GENERATED' }, include: { lineItems: true }, orderBy: { createdAt: 'desc' } }),
      this.db.mentoringClassSession.findMany({ where: { activationId: { in: ids }, status: 'VERIFIED' }, select: { activationId: true, date: true, verifiedMinutes: true } }),
    ]);

    // Classes that will use paid time: held but not verified yet, then the scheduled ones ahead. The class list answers for at most 31 days at a time.
    const ahead: ClassView[] = [];
    for (let from = addDays(today, -WAITING_LOOKBACK_DAYS); from <= end; from = addDays(from, RANGE_DAYS)) {
      const to = addDays(from, RANGE_DAYS - 1) < end ? addDays(from, RANGE_DAYS - 1) : end;
      ahead.push(...(await this.classes.classesOf(ids, from, to, now)));
    }

    for (const row of rows) {
      const own = quotations.filter((q) => q.studentId === row.studentId);
      // The latest quotation Finance accepted sets the price per hour; students with none use their latest one.
      const accepted = own.filter((q) => q.financeAcceptedAt).sort((a, b) => (b.financeAcceptedAt as Date).getTime() - (a.financeAcceptedAt as Date).getTime());
      const quotation = accepted[0] ?? own[0] ?? null;
      const rate = rateFromQuotation(quotation);

      const expected: PaymentFacts['expected'] = [];
      for (const c of ahead) {
        if (c.activationId !== row.id) continue;
        const minutes = c.scheduledMinutes ?? Math.max(0, c.endMinute - c.startMinute);
        if (c.date <= today && WAITING_STATES.includes(c.state)) expected.push({ date: c.date, minutes, kind: 'WAITING' });
        else if (c.date >= today && ['SCHEDULED', 'RESCHEDULED'].includes(c.state)) expected.push({ date: c.date, minutes, kind: 'SCHEDULED' });
      }
      expected.sort((x, y) => x.date.localeCompare(y.date));

      const held = verified.filter((v) => v.activationId === row.id).map((v) => ({ date: v.date.toISOString().slice(0, 10), minutes: v.verifiedMinutes ?? 0 }));
      const facts: PaymentFacts = {
        today,
        currency: quotation?.currency ?? 'AED',
        invoices: invoices.filter((i) => i.studentId === row.studentId).map((i) => ({
          id: i.id,
          businessId: i.businessId,
          status: i.status,
          total: Number(i.total),
          registrationFee: i.lineItems.filter((l) => l.type === 'REGISTRATION_FEE').reduce((sum, l) => sum + Number(l.totalAmount), 0),
          payments: [
            ...i.payments.map((p) => ({ id: p.id, businessId: p.businessId, amount: Number(p.amount), status: p.status, receivedAt: p.receivedAt.toISOString().slice(0, 10), refundedAmount: p.refunds.filter((r) => r.status === 'EXECUTED').reduce((sum, r) => sum + Number(r.amount), 0) })),
            ...i.collections.map(collectionAsPayment),
          ],
          installments: i.installments.map((x) => ({ sequence: x.sequence, amount: Number(x.amount), amountPaid: Number(x.amountPaid), dueDate: x.dueDate.toISOString().slice(0, 10), status: x.status })),
        })),
        hourlyRate: rate?.rate ?? null,
        rateSource: rate?.source ?? null,
        consumedMinutes: held.reduce((sum, c) => sum + c.minutes, 0),
        expected,
        horizonEnd: end,
      };
      const summary = summarizePayment(facts);
      out.set(row.id, { facts, summary, quotation: quotationPrice(quotation), balance: paidBalance({ today, tuitionPaid: summary.tuitionPaid, paidMinutes: summary.paidMinutes, verified: held, expected }) });
    }
    return out;
  }

  /**
   * Every class already held for these students, verified or still waiting for someone. For Finance, to find students who are taught without
   * a bill. A cancelled activation keeps only its verified classes: its timetable no longer says what happened.
   */
  async heldClasses(rows: ReadonlyArray<{ id: string; status: string; createdAt: Date }>, now: Date = new Date()): Promise<Map<string, HeldClass[]>> {
    const out = new Map<string, HeldClass[]>(rows.map((r) => [r.id, []]));
    if (rows.length === 0) return out;
    const verified = await this.db.mentoringClassSession.findMany({
      where: { activationId: { in: rows.map((r) => r.id) }, status: 'VERIFIED' },
      select: { activationId: true, date: true, verifiedMinutes: true, subjectId: true },
    });
    for (const v of verified) {
      if (v.verifiedMinutes) out.get(v.activationId)?.push({ date: v.date.toISOString().slice(0, 10), minutes: v.verifiedMinutes, subjectId: v.subjectId, verified: true });
    }

    const live = rows.filter((r) => r.status !== 'CANCELLED');
    if (live.length === 0) return out;
    const today = await this.today(now);
    const oldest = addDays(today, -HELD_LOOKBACK_DAYS);
    const started = live.map((r) => r.createdAt.toISOString().slice(0, 10)).sort()[0];
    for (let from = started > oldest ? started : oldest; from <= today; from = addDays(from, RANGE_DAYS)) {
      const to = addDays(from, RANGE_DAYS - 1) < today ? addDays(from, RANGE_DAYS - 1) : today;
      for (const c of await this.classes.classesOf(live.map((r) => r.id), from, to, now)) {
        if (!WAITING_STATES.includes(c.state)) continue;
        out.get(c.activationId)?.push({ date: c.date, minutes: c.scheduledMinutes ?? Math.max(0, c.endMinute - c.startMinute), subjectId: c.subjectId, verified: false });
      }
    }
    return out;
  }

  /** Whether this person may see the student's payments: the assigned Mentor, or someone who sees the whole department. */
  async maySeePaymentsOf(studentId: string, userId: string): Promise<boolean> {
    const scope = await this.access.scopeFor(userId);
    if (!scope.all && !scope.assigned) return false;
    const a = await this.db.mentoringActivation.findFirst({ where: { studentId, ...(scope.all ? {} : { currentMentorUserId: userId }) }, select: { id: true } });
    return a !== null;
  }

  private async openStops(ids: string[]): Promise<Map<string, Date>> {
    const stops = ids.length ? await this.db.mentoringPaymentStop.findMany({ where: { activationId: { in: ids }, endedAt: null } }) : [];
    return new Map(stops.map((s) => [s.activationId, s.startedAt]));
  }

  /** The balance as the pages show it, for one student whose record the caller already loaded. */
  async view(activationId: string, balance: PaidBalance): Promise<BalanceView> {
    const [stops, stopEnabled] = await Promise.all([this.openStops([activationId]), this.stopEnabled()]);
    return { ...balance, stoppedSince: stops.get(activationId)?.toISOString() ?? null, stopEnabled };
  }

  /** One student's balance, for the top of the profile. Shown to the same people as the Payment tab. */
  async balanceFor(activationId: string, scope: MentoringScope, now: Date = new Date()): Promise<BalanceView> {
    const a = await this.db.mentoringActivation.findFirst({ where: { AND: [{ id: activationId }, this.access.visibilityWhere(scope)] } });
    if (!a) throw new NotFoundException('Student not found');
    if (!scope.all && a.currentMentorUserId !== scope.userId) throw new ForbiddenException('Payment details are shown to the assigned Mentor, the Mentoring Head and the CEO only');
    const money = (await this.money([a], now)).get(a.id) as StudentMoney;
    return this.view(a.id, money.balance);
  }

  async stopEnabled(): Promise<boolean> {
    return (await this.db.mentoringSetting.findUnique({ where: { id: 'default' } }))?.stopUnpaidClasses ?? false;
  }

  /**
   * The students whose payment needs attention, most urgent first: a Mentor's own, or the department for the Head and the CEO. With the stop
   * switched off, the STOPPED rows are the students it would stop, which is the list to read before switching it on.
   */
  async list(scope: MentoringScope, now: Date = new Date()): Promise<{ rows: BalanceRow[]; stopEnabled: boolean; canConfigure: boolean; checked: number }> {
    this.access.requireAnyScope(scope);
    const activations = await this.db.mentoringActivation.findMany({ where: { status: 'ACTIVATED', ...(scope.all ? {} : { currentMentorUserId: scope.userId }) } });
    const ids = activations.map((a) => a.id);
    const mentorIds = [...new Set(activations.map((a) => a.currentMentorUserId).filter((u): u is string => !!u))];
    const [money, stops, students, mentors, stopEnabled] = await Promise.all([
      this.money(activations, now),
      this.openStops(ids),
      this.db.student.findMany({ where: { id: { in: activations.map((a) => a.studentId) } } }),
      this.db.employee.findMany({ where: { userId: { in: mentorIds } } }),
      this.stopEnabled(),
    ]);
    const rows = activations.map((a): BalanceRow => {
      const s = students.find((x) => x.id === a.studentId);
      const m = mentors.find((x) => x.userId === a.currentMentorUserId);
      return {
        ...(money.get(a.id) as StudentMoney).balance,
        activationId: a.id,
        studentName: s ? `${s.firstName} ${s.lastName ?? ''}`.trim() : 'Student',
        studentCode: s?.businessId ?? null,
        mentorName: m ? `${m.firstName} ${m.lastName}`.trim() : null,
        stoppedSince: stops.get(a.id)?.toISOString() ?? null,
        stopEnabled,
      };
    }).filter((r) => r.state !== 'OK');
    rows.sort((a, b) => URGENCY[a.state] - URGENCY[b.state] || b.extraClasses - a.extraClasses || a.leftClasses - b.leftClasses || a.studentName.localeCompare(b.studentName));
    return { rows, stopEnabled, canConfigure: scope.perms.has('mentoring.allocation.configure'), checked: activations.length };
  }

  /** Switches the stop on or off. The route allows only people who configure the department; the change is audited and applied at once. */
  async setStopEnabled(enabled: boolean, userId: string, now: Date = new Date()): Promise<{ stopEnabled: boolean } & BalanceSyncResult> {
    await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const before = (await tx.mentoringSetting.findUnique({ where: { id: 'default' } }))?.stopUnpaidClasses ?? false;
      if (before === enabled) return;
      await tx.mentoringSetting.upsert({ where: { id: 'default' }, create: { id: 'default', stopUnpaidClasses: enabled, updatedByUserId: userId }, update: { stopUnpaidClasses: enabled, updatedByUserId: userId } });
      await tx.auditEvent.create({ data: { entityType: 'MentoringSetting', entityId: 'default', action: 'UPDATE', actorUserId: userId, oldValue: { stopUnpaidClasses: before }, newValue: { stopUnpaidClasses: enabled } } });
    });
    return { stopEnabled: enabled, ...(await this.sync(now)) };
  }

  /**
   * One pass over every active student: sends the Mentor what is new about a balance, stops the classes of a student whose extra classes are
   * used up, and starts them again once a payment covers them. Safe to repeat: an alert is keyed by the payment it is about, and a student has
   * at most one open stop.
   */
  async sync(now: Date = new Date()): Promise<BalanceSyncResult> {
    const result: BalanceSyncResult = { alerts: 0, stopped: 0, resumed: 0 };
    const activations: ActivationRow[] = await this.db.mentoringActivation.findMany({ where: { status: 'ACTIVATED' } });
    const ids = activations.map((a) => a.id);
    const [money, stops, students, enabled, today] = await Promise.all([
      this.money(activations, now), this.openStops(ids), this.db.student.findMany({ where: { id: { in: activations.map((a) => a.studentId) } } }), this.stopEnabled(), this.today(now),
    ]);
    for (const a of activations) {
      const m = money.get(a.id) as StudentMoney;
      const student = students.find((s) => s.id === a.studentId);
      const name = student ? `${student.firstName} ${student.lastName ?? ''}`.trim() : 'your student';
      const shouldStop = enabled && m.balance.state === 'STOPPED';
      try {
        if (shouldStop && !stops.has(a.id)) {
          await this.db.mentoringPaymentStop.create({ data: { activationId: a.id, openKey: a.id, paidClasses: m.balance.paidClasses, extraClasses: m.balance.extraClasses, startedAt: now } });
          result.stopped += 1;
        } else if (!shouldStop && stops.has(a.id)) {
          await this.db.mentoringPaymentStop.updateMany({ where: { activationId: a.id, endedAt: null }, data: { endedAt: now, openKey: null } });
          result.resumed += 1;
        }
        if (a.currentMentorUserId) result.alerts += await this.sendAlerts(a, a.currentMentorUserId, balanceAlerts(m.balance, name, m.summary.paidMinutes, today, enabled));
      } catch (err) {
        // One student's failure, or an overlapping run that got there first, never holds back the others.
        this.logger.warn(`Payment balance of ${a.id} was not updated: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (result.alerts || result.stopped || result.resumed) this.logger.log(`Payment balances: ${JSON.stringify(result)}`);
    return result;
  }

  private async sendAlerts(a: ActivationRow, mentorUserId: string, alerts: ReturnType<typeof balanceAlerts>): Promise<number> {
    let sent = 0;
    for (const alert of alerts) {
      const dedupeKey = `payment:${a.id}:${mentorUserId}:${alert.key}`;
      if (await this.db.notification.findUnique({ where: { dedupeKey } })) continue;
      await this.db.notification.create({ data: { recipientUserId: mentorUserId, type: alert.type, entityType: ENTITY, entityId: a.id, action: `/mentoring/students/${a.id}?tab=payment`, message: alert.message, dedupeKey } });
      sent += 1;
    }
    return sent;
  }
}
