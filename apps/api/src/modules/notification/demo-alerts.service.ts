import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../common/prisma/prisma.service';
import { formatIndiaDateTime } from '../../common/time/business-time';

import { AlertsService, fullName } from './alerts.service';

/** What DemoService puts on the notifications queue. */
export interface DemoAlertJob {
  type: string;
  entityId: string;
  recipientUserId?: string;
}

/**
 * Writes the demo alerts. The demo is read again here, after it was saved, so the words, the time and the person are the
 * current ones, and a change that was undone sends nothing.
 */
@Injectable()
export class DemoAlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
  ) {}

  async send(job: DemoAlertJob, jobKey: string): Promise<number> {
    const demo = await this.prisma.demo.findUnique({
      where: { id: job.entityId },
      select: {
        id: true, status: true, scheduledAt: true, tutorId: true, bookedByUserId: true, studentId: true,
        subject: { select: { name: true } },
        student: { select: { firstName: true, lastName: true, lead: { select: { id: true, assignedToUserId: true } }, enrollmentHandover: { select: { id: true } }, Quotation: { select: { id: true }, take: 1 } } },
      },
    });
    // The job can run before the booking is visible: it is tried again.
    if (!demo) throw new Error(`Demo ${job.entityId} not found`);
    const booking = await this.prisma.demoBooking.findFirst({ where: { OR: [{ id: demo.id }, { legacyDemoId: demo.id }] }, select: { coordinatorId: true, parentReply: true, parentReplyBy: true } });

    const student = fullName(demo.student);
    const what = `${student}, ${demo.subject.name}`;
    const when = formatIndiaDateTime(demo.scheduledAt);
    const about = { entityType: 'demo', entityId: demo.id, action: `/demos/${demo.id}`, key: jobKey };
    const to = [job.recipientUserId];

    switch (job.type) {
      case 'DEMO_BOOKED':
        if (demo.status === 'CANCELLED') return 0;
        return this.alerts.deliver({
          ...about, type: 'DEMO_BOOKED', key: `demo-booked:${demo.id}`,
          message: `New demo: ${what}, ${when}. Choose a tutor.`,
          to: booking?.coordinatorId ? [booking.coordinatorId] : await this.alerts.usersWithRole('DEMO_HEAD'),
          except: demo.bookedByUserId,
        });
      case 'DEMO_ASSIGNED':
        if (demo.tutorId !== job.recipientUserId) return 0;
        return this.alerts.deliver({ ...about, type: job.type, message: `You have a demo: ${what}, ${when}.`, to });
      case 'DEMO_UNASSIGNED':
        if (demo.tutorId === job.recipientUserId) return 0;
        return this.alerts.deliver({ ...about, type: job.type, action: '/demos', message: `Another tutor will take the demo of ${what}, ${when}.`, to });
      case 'DEMO_RESCHEDULED':
        return this.alerts.deliver({ ...about, type: job.type, message: `Demo moved: ${what}. New time: ${when}.`, to });
      case 'DEMO_CANCELLED':
        if (demo.status !== 'CANCELLED') return 0;
        return this.alerts.deliver({ ...about, type: job.type, message: `Demo cancelled: ${what}, ${when}.${job.recipientUserId === booking?.coordinatorId ? ' Sales closed the lead.' : ''}`, to });
      case 'DEMO_COMPLETED': {
        if (demo.status !== 'COMPLETED') return 0;
        const sold = demo.student.Quotation.length > 0 || demo.student.enrollmentHandover !== null;
        return this.alerts.deliver({
          ...about, type: sold ? 'DEMO_DONE' : 'DEMO_COMPLETED', action: `/leads/${demo.student.lead.id}`, key: `demo-completed:${demo.id}`,
          message: `Demo complete: ${what}.${sold ? '' : ' Send the quotation.'}`,
          to: await this.salesOwner(demo.student.lead),
        });
      }
      case 'DEMO_NO_SHOW':
        if (demo.status !== 'NO_SHOW') return 0;
        return this.alerts.deliver({
          ...about, type: 'DEMO_NO_SHOW', action: `/leads/${demo.student.lead.id}`, key: `demo-no-show:${demo.id}:${demo.scheduledAt.getTime()}`,
          message: `Demo missed: ${what}, ${when}. Agree a new time with the family.`,
          to: await this.salesOwner(demo.student.lead),
        });
      case 'DEMO_NO_SHOW_BY_SALES':
        if (demo.status !== 'NO_SHOW') return 0;
        return this.alerts.deliver({ ...about, type: job.type, message: `Sales marked the demo missed: ${what}, ${when}.`, to: await this.demoTeam(booking) });
      case 'DEMO_PARENT_REPLY': {
        const said = booking?.parentReply === 'NEW_TIME' ? 'The parent wants another time' : booking?.parentReply === 'NOT_COMING' ? 'The parent is not coming' : null;
        if (!said || demo.status === 'CANCELLED') return 0;
        return this.alerts.deliver({ ...about, type: job.type, message: `${said}: ${what}, ${when}.`, to: await this.demoTeam(booking), except: booking?.parentReplyBy });
      }
      default:
        return 0;
    }
  }

  private async demoTeam(booking: { coordinatorId: string | null } | null): Promise<string[]> {
    return booking?.coordinatorId ? [booking.coordinatorId] : this.alerts.usersWithRole('DEMO_HEAD');
  }

  private async salesOwner(lead: { assignedToUserId: string | null }): Promise<string[]> {
    return lead.assignedToUserId ? [lead.assignedToUserId] : this.alerts.usersWithRole('SALES_HEAD');
  }
}
