import { Injectable, Logger } from '@nestjs/common';
import { BillSourceDepartment, InvoiceStatus, VerificationStatus } from '@prisma/client';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { EnrolResult, MentoringHandoverService } from '../../mentoring/mentoring-handover.service';
import { businessToday } from '../business-day';
import { DirectoryService } from '../receivables/directory.service';

import { LAST_CONTACT, nextStep, restToCollect } from './pending-payment';

/** How long before someone is reminded (owner decision 2026-12-22). */
export const PAYMENT_TIMINGS = {
  /** Finance has not checked a payment. */
  checkHours: 24,
  /** The sender has not fixed a returned payment: first the sender, then their head. */
  returnedHours: 24,
  returnedHeadHours: 48,
  /** The rest of a part payment: on the due date, then every few days; the head once after a week. */
  restEveryDays: 3,
  restHeadDays: 7,
} as const;

/** Which "rest is due" reminder applies today: 0 on the due date, 1 three days later, and so on. Null before it is due. */
export function restReminderNumber(daysLate: number): number | null {
  return daysLate < 0 ? null : Math.floor(daysLate / PAYMENT_TIMINGS.restEveryDays);
}

/** A typed reason ends as a sentence, so the text after it does not run on. */
export function asSentence(reason: string): string {
  const text = reason.trim();
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

interface Alert {
  type: string;
  message: string;
  action: string;
  to: Array<string | null | undefined>;
  /** Never told about their own action. */
  except?: string;
  /** Sent once per person per key. */
  key?: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Tells people what happened to a payment, and reminds them when it stops moving. An alert never changes
 * money. A failed alert is logged and never undoes the payment it is about.
 */
@Injectable()
export class PaymentAlertsService {
  private readonly logger = new Logger(PaymentAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: DirectoryService,
    private readonly handover: MentoringHandoverService,
  ) {}

  // ── What just happened ──────────────────────────────────────────────────────

  async submitted(submissionId: string) {
    await this.safely('submitted', async () => {
      const f = await this.facts(submissionId);
      await this.send(f.bill.id, {
        type: 'PAYMENT_TO_VERIFY',
        message: `${f.amount} for ${f.student} (${f.bill.businessId}) is waiting to be checked.${f.extra ? ` The parent paid ${f.extra} more than the bill.` : ''}`,
        action: '/finance/money-in/verify',
        to: await this.directory.usersWithPermission('finance.submission.verify'),
        except: f.submittedBy,
      });
    });
  }

  /**
   * After a verified payment: enrols the student when they can be, then tells the sender. Runs after the money
   * is saved, so a problem with enrolling never blocks Finance; the hourly check tries again.
   */
  async verified(submissionId: string, receipt: string, actorUserId: string): Promise<{ enrolment: EnrolResult | null }> {
    const done: { enrolment: EnrolResult | null } = { enrolment: null };
    await this.safely('enrol after payment', async () => {
      const f = await this.facts(submissionId);
      if (f.leadId) done.enrolment = await this.enrol(f.leadId, actorUserId, 'Enrolled automatically: Finance verified the payment');
    });
    await this.safely('verified', async () => {
      const f = await this.facts(submissionId);
      const parts = [`Finance verified ${f.amount} for ${f.student}. Receipt ${receipt}.`];
      if (f.bill.outstanding.gt(0)) parts.push(`${f.bill.currency} ${f.bill.outstanding.toFixed(2)} is still owed.`);
      if (done.enrolment?.state === 'ENROLLED') parts.push('The student is enrolled and with Mentoring.');
      if (done.enrolment?.state === 'NO_DEMO') parts.push('Not enrolled yet: this student has no completed demo. The student is enrolled automatically once one is completed.');
      if (done.enrolment?.state === 'NO_SUBJECTS') parts.push('Not enrolled yet: the student has no subject.');
      await this.send(f.bill.id, { type: 'PAYMENT_VERIFIED', message: parts.join(' '), action: f.senderPage, to: [f.submittedBy, f.collector], except: actorUserId });
    });
    return done;
  }

  async sentBack(submissionId: string, outcome: 'RETURNED' | 'REJECTED', reason: string, actorUserId: string) {
    await this.safely('sent back', async () => {
      const f = await this.facts(submissionId);
      const returned = outcome === 'RETURNED';
      await this.send(f.bill.id, {
        type: returned ? 'PAYMENT_RETURNED' : 'PAYMENT_REJECTED',
        message: `Finance ${returned ? 'returned' : 'rejected'} the payment for ${f.student}: ${asSentence(reason)}${returned ? ' Correct it and send it again.' : ''}`,
        action: f.senderPage,
        to: [f.submittedBy, ...(returned ? [] : await this.heads(f.bill.sourceDepartment))],
        except: actorUserId,
      });
    });
  }

  /** A verified payment was taken back. The student stays enrolled; people decide what happens to the classes. */
  async reversed(invoiceId: string, reason: string, actorUserId: string) {
    await this.safely('reversed', async () => {
      const b = await this.billFacts(invoiceId);
      await this.send(b.bill.id, {
        type: 'PAYMENT_REVERSED',
        message: `A payment for ${b.student} (${b.bill.businessId}) was reversed: ${asSentence(reason)} ${b.bill.currency} ${b.bill.outstanding.toFixed(2)} is owed again.`,
        action: b.senderPage,
        to: [b.bill.createdBy, b.collector],
        except: actorUserId,
      });
      // The Mentor works from the student's page, not the bill.
      if (b.mentor && b.mentor !== b.collector) {
        await this.send(b.bill.id, {
          type: 'PAYMENT_REVERSED',
          message: `A payment for ${b.student} was reversed: ${asSentence(reason)} The student stays enrolled. Decide whether to pause classes.`,
          action: `/mentoring/students/${b.activationId}?tab=payment`,
          to: [b.mentor],
          except: actorUserId,
        });
      }
    });
  }

  // ── Enrol the students whose payment is verified ────────────────────────────

  /** `tellOwner`: Sales already hears about it with the verified payment, but not when it happens later. */
  async enrol(leadId: string, actorUserId: string, reason: string, tellOwner = false): Promise<EnrolResult> {
    const result = await this.handover.enrolPaidLead(leadId, actorUserId, reason);
    if (result.state === 'ENROLLED') await this.safely('enrolled', () => this.enrolled(result.studentIds, tellOwner));
    return result;
  }

  /** A demo was completed: a family that already paid is enrolled now. Never disturbs completing the demo. */
  async demoCompleted(studentId: string, actorUserId: string) {
    await this.safely('enrol after demo', async () => {
      const student = await this.prisma.student.findUnique({ where: { id: studentId }, select: { leadId: true } });
      if (student) await this.enrol(student.leadId, actorUserId, 'Enrolled automatically: paid before the demo, and the demo is now completed', true);
    });
  }

  /** The Sales Head let a second child enrol without a demo: enrolled now if already paid. The hourly check tries again. */
  async demoSkipped(leadId: string, actorUserId: string) {
    await this.safely('enrol after skipped demo', async () => {
      await this.enrol(leadId, actorUserId, 'Enrolled automatically: the payment is verified and the demo was skipped', true);
    });
  }

  private async enrolled(studentIds: string[], tellOwner: boolean) {
    const rows = await this.prisma.mentoringActivation.findMany({
      where: { studentId: { in: studentIds }, status: { not: 'CANCELLED' } },
      select: { id: true, currentMentorUserId: true, student: { select: { firstName: true, lastName: true, businessId: true, demoSkippedAt: true, lead: { select: { id: true, assignedToUserId: true } } } } },
    });
    const heads = await this.directory.usersWithPermission('mentoring.allocation.manage');
    // Mentoring already told these heads that the student waits for a Mentor: one alert is enough.
    const queued = await this.prisma.notification.findMany({
      where: { type: 'MENTORING_AWAITING_ALLOCATION', entityId: { in: rows.map((r) => r.id) } },
      select: { entityId: true, recipientUserId: true },
    });
    const alreadyTold = new Set(queued.map((n) => `${n.entityId}:${n.recipientUserId}`));
    for (const r of rows) {
      const name = [r.student.firstName, r.student.lastName].filter(Boolean).join(' ');
      await this.send(r.id, {
        type: 'STUDENT_ENROLLED_BY_PAYMENT',
        message: `${name} (${r.student.businessId}) paid and is enrolled.${r.currentMentorUserId ? '' : ' Assign a Mentor.'}`,
        action: `/mentoring/students/${r.id}`,
        to: heads.filter((id) => !alreadyTold.has(`${r.id}:${id}`)),
        key: `enrolled:${r.id}`,
      }, 'MentoringActivation');
      if (tellOwner) {
        const skipped = r.student.demoSkippedAt !== null;
        await this.send(r.id, {
          type: 'STUDENT_ENROLLED_BY_PAYMENT',
          message: `${name} (${r.student.businessId}) is enrolled and with Mentoring: the payment is verified and the demo is ${skipped ? 'skipped' : 'completed'}.`,
          action: `/leads/${r.student.lead.id}`,
          to: [r.student.lead.assignedToUserId],
          key: `enrolled-owner:${r.id}`,
        }, 'MentoringActivation');
      }
    }
  }

  // ── Hourly check ────────────────────────────────────────────────────────────

  /** Safe to run as often as you like: every reminder is keyed, so nobody gets the same one twice. */
  async runTimed(now: Date = new Date()): Promise<{ sent: number; enrolled: number }> {
    let sent = 0;
    sent += await this.slowChecks(now);
    sent += await this.slowFixes(now);
    sent += await this.restOwed(now);
    return { sent, enrolled: await this.enrolMissed() };
  }

  private async slowChecks(now: Date) {
    const rows = await this.prisma.paymentSubmission.findMany({
      where: { verification: VerificationStatus.PENDING_VERIFICATION, pendingSince: { lte: new Date(now.getTime() - PAYMENT_TIMINGS.checkHours * HOUR) } },
      select: { id: true, pendingSince: true },
    });
    if (rows.length === 0) return 0;
    // Only a Finance Manager can both verify and reverse a payment, so this finds them without naming a role.
    const reversers = new Set(await this.directory.usersWithPermission('finance.collection.reverse'));
    const managers = (await this.directory.usersWithPermission('finance.submission.verify')).filter((id) => reversers.has(id));
    let sent = 0;
    for (const r of rows) {
      const f = await this.facts(r.id);
      sent += await this.send(f.bill.id, {
        type: 'PAYMENT_CHECK_LATE',
        message: `${f.amount} for ${f.student} (${f.bill.businessId}) has waited more than ${PAYMENT_TIMINGS.checkHours} hours to be checked.`,
        action: '/finance/money-in/verify',
        to: managers,
        key: `payment-check-late:${r.id}:${r.pendingSince.getTime()}`,
      });
    }
    return sent;
  }

  private async slowFixes(now: Date) {
    const rows = await this.prisma.paymentSubmission.findMany({
      where: {
        verification: VerificationStatus.RETURNED,
        verifiedAt: { lte: new Date(now.getTime() - PAYMENT_TIMINGS.returnedHours * HOUR) },
        invoice: { status: { not: InvoiceStatus.VOIDED } },
      },
      select: { id: true, verifiedAt: true },
    });
    let sent = 0;
    for (const r of rows) {
      const f = await this.facts(r.id);
      const at = (r.verifiedAt as Date).getTime();
      const message = `The payment for ${f.student} (${f.bill.businessId}) was returned by Finance and is not corrected yet.`;
      sent += await this.send(f.bill.id, { type: 'PAYMENT_FIX_LATE', message, action: f.senderPage, to: [f.submittedBy], key: `payment-fix-late:${r.id}:${at}` });
      if (now.getTime() - at >= PAYMENT_TIMINGS.returnedHeadHours * HOUR) {
        sent += await this.send(f.bill.id, {
          type: 'PAYMENT_FIX_LATE',
          message,
          action: `/finance/money-in/bills/${f.bill.id}`,
          to: await this.heads(f.bill.sourceDepartment),
          except: f.submittedBy,
          key: `payment-fix-late-head:${r.id}:${at}`,
        });
      }
    }
    return sent;
  }

  /** The rest of a payment on a quotation's bill, chased by whoever collects it. */
  private async restOwed(now: Date) {
    const today = businessToday(now);
    const daysSince = (d: Date) => Math.round((today.getTime() - d.getTime()) / DAY);
    const rows = await this.prisma.invoice.findMany({ where: restToCollect(today), select: { id: true, dueDate: true, collectionFollowUps: LAST_CONTACT } });
    let sent = 0;
    for (const r of rows) {
      const next = nextStep(r);
      if (!next) continue;
      const late = r.dueDate ? daysSince(r.dueDate) : 0;
      const n = restReminderNumber(daysSince(next.date));
      if (n === null && late < PAYMENT_TIMINGS.restHeadDays) continue;
      const b = await this.billFacts(r.id);
      const owed = `${b.bill.currency} ${b.bill.outstanding.toFixed(2)}`;
      const lateText = late <= 0 ? `${owed} is due today from the family of ${b.student} (${b.bill.businessId}).` : `${owed} from the family of ${b.student} (${b.bill.businessId}) is ${late} day${late === 1 ? '' : 's'} late.`;
      const message = next.step === 'CALL' ? `Call the family of ${b.student} again. ${owed} is pending (${b.bill.businessId}).` : lateText;
      // Sales works the rest on the lead: the next date and the payment are both there.
      const action = b.bill.sourceDepartment === BillSourceDepartment.SALES && b.leadId ? `/leads/${b.leadId}?tab=finance` : `/finance/money-in/bills/${b.bill.id}`;
      const key = (d: Date) => d.toISOString().slice(0, 10);
      if (n !== null) sent += await this.send(b.bill.id, { type: 'PAYMENT_REST_DUE', message, action, to: [b.collector ?? b.bill.createdBy], key: `payment-rest:${r.id}:${key(next.date)}:${n}` });
      if (late >= PAYMENT_TIMINGS.restHeadDays) {
        sent += await this.send(b.bill.id, {
          type: 'PAYMENT_REST_DUE',
          message: lateText,
          action,
          to: await this.heads(b.bill.sourceDepartment),
          except: b.collector ?? b.bill.createdBy,
          key: `payment-rest-head:${r.id}:${key(r.dueDate as Date)}`,
        });
      }
    }
    return sent;
  }

  /** Students who paid but were not handed over: a demo completed since, or enrolling failed the first time. */
  private async enrolMissed() {
    const rows = await this.prisma.invoice.findMany({
      where: {
        // Only sales made through Send to Finance: an old paid bill never enrols a family out of the blue.
        quotationId: { not: null },
        status: { not: InvoiceStatus.VOIDED },
        amountPaid: { gt: 0 },
        student: { enrollmentHandover: null, requirements: { some: {} }, OR: [{ demos: { some: { status: 'COMPLETED' } } }, { demoSkippedAt: { not: null } }] },
      },
      distinct: ['studentId'],
      select: { student: { select: { leadId: true } }, collections: { where: { status: 'POSTED' }, orderBy: { createdAt: 'desc' }, take: 1, select: { verifiedBy: true } } },
    });
    let enrolled = 0;
    const done = new Set<string>();
    for (const r of rows) {
      const actor = r.collections[0]?.verifiedBy;
      if (!actor || done.has(r.student.leadId)) continue;
      done.add(r.student.leadId);
      await this.safely('hourly enrol', async () => {
        const result = await this.enrol(r.student.leadId, actor, 'Enrolled automatically: the payment is verified and a demo is completed', true);
        if (result.state === 'ENROLLED') enrolled += result.studentIds.length;
      });
    }
    return enrolled;
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private heads(department: BillSourceDepartment | null) {
    return this.directory.usersWithPermission(department === BillSourceDepartment.ACADEMICS ? 'finance.bill.read.academics' : 'finance.bill.read.sales');
  }

  private async billFacts(invoiceId: string) {
    const bill = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: {
        student: {
          select: {
            firstName: true,
            lastName: true,
            leadId: true,
            lead: { select: { assignedToUserId: true } },
            mentoringActivation: { select: { id: true, status: true, currentMentorUserId: true } },
          },
        },
      },
    });
    const activation = bill.student.mentoringActivation && bill.student.mentoringActivation.status !== 'CANCELLED' ? bill.student.mentoringActivation : null;
    const mentor = activation?.currentMentorUserId ?? null;
    const academics = bill.sourceDepartment === BillSourceDepartment.ACADEMICS;
    return {
      bill,
      student: [bill.student.firstName, bill.student.lastName].filter(Boolean).join(' '),
      leadId: bill.student.leadId,
      mentor,
      activationId: activation?.id ?? null,
      /** Sales collects the first sale to the end, even after enrolment; the Mentor collects the rest. */
      collector: academics ? mentor : bill.student.lead.assignedToUserId,
      senderPage: `/finance/money-in/bills/${bill.id}`,
    };
  }

  private async facts(submissionId: string) {
    const s = await this.prisma.paymentSubmission.findUniqueOrThrow({ where: { id: submissionId } });
    const b = await this.billFacts(s.invoiceId);
    return { ...b, submittedBy: s.submittedBy, amount: `${s.currency} ${s.amountReceived.toFixed(2)}`, extra: s.extraReceived ? `${s.currency} ${s.extraReceived.toFixed(2)}` : null };
  }

  private async send(entityId: string, a: Alert, entityType = 'Invoice'): Promise<number> {
    const to = [...new Set(a.to.filter((id): id is string => !!id && id !== a.except))];
    if (to.length === 0) return 0;
    const { count } = await this.prisma.notification.createMany({
      data: to.map((recipientUserId) => ({
        recipientUserId,
        type: a.type,
        entityType,
        entityId,
        action: a.action,
        message: a.message,
        dedupeKey: a.key ? `${a.key}:${recipientUserId}` : null,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  private async safely(what: string, fn: () => Promise<void>) {
    try {
      await fn();
    } catch (err) {
      this.logger.error(`Payment alert "${what}" failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
