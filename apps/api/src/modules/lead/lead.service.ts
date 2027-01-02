import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DemoStatus, LeadAssignmentType, LeadStatus, Prisma } from '@prisma/client';

import { indiaDayRange } from '../../common/time/business-time';
import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { demoTeamLeadWhere, demoTeamWorksOnLead } from '../../common/lead-access/demo-lead-access';
import { encodeCursor, pageStart } from '../../common/pagination/paginate.util';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { RbacService } from '../../common/rbac/rbac.service';
import { onlyWritten } from '../demo/demo-report-written';
import { DemoService } from '../demo/demo.service';
import { leadsWithPaymentPending } from '../follow-up/payment-pending';
import { HANDOVER_TRIGGER_STATUS, MentoringHandoverService, OPEN_ACTIVATION_STATUSES } from '../mentoring/mentoring-handover.service';
import { AlertsService } from '../notification/alerts.service';
import { RoundRobinService } from '../round-robin/round-robin.service';

import { CreateLeadDto } from './dto/create-lead.dto';
import { CreateSalesNoteDto } from './dto/create-sales-note.dto';
import { LeadQueryDto } from './dto/lead-query.dto';
import { ReassignLeadDto } from './dto/reassign-lead.dto';
import { UpdateLeadStatusDto } from './dto/update-lead-status.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { UpdateSalesNoteDto } from './dto/update-sales-note.dto';
import { hasIncompleteNewPhone, INCOMPLETE_PHONE_MESSAGE } from './lead-phone';

/** Lead statuses only the demo workflow sets; Change Status refuses them. */
export const SYSTEM_ONLY_LEAD_STATUSES: LeadStatus[] = [LeadStatus.DEMO_BOOKED, LeadStatus.DEMO_COMPLETED];
/** A closed lead: no demo is booked for it, and its open demos can be cancelled with it. */
export const CLOSED_LEAD_STATUSES: LeadStatus[] = [LeadStatus.NOT_INTERESTED, LeadStatus.LOST, LeadStatus.JUNK];

/** People who can own a lead. */
export const SALES_ROLES = ['SALES_HEAD', 'SALES_COUNSELLOR'];

@Injectable()
export class LeadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idGen: IdGeneratorService,
    private readonly roundRobin: RoundRobinService,
    private readonly mentoringHandover: MentoringHandoverService,
    @Optional() private readonly rbac?: RbacService,
    @Optional() private readonly demos?: DemoService,
    @Optional() private readonly alerts?: AlertsService,
  ) {}

  private async permissionsOf(userId: string): Promise<ReadonlySet<string>> {
    return this.rbac ? this.rbac.getPermissionsForUser(userId) : new Set<string>();
  }

  /**
   * Ownership verification helper. Throws if forbidden. Sales: the lead's owner or lead.read-all. Demo team: the
   * families whose demos they work on (lead.work.demo). What each may do is still decided by the endpoint permission.
   */
  private async checkOwnership(leadId: string, userId: string, hasReadAll: boolean): Promise<'SALES' | 'DEMO_TEAM'> {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: { assignedToUserId: true },
    });
    if (!lead) throw new NotFoundException('Lead not found');

    if (!hasReadAll && lead.assignedToUserId !== userId) {
      if (await demoTeamWorksOnLead(this.prisma, leadId, userId, await this.permissionsOf(userId))) return 'DEMO_TEAM';
      throw new ForbiddenException('You do not have access to this lead');
    }
    return 'SALES';
  }

  /**
   * The counsellor who already has this phone number, from its newest lead: a family that enquires again goes back to
   * them, not to the next person in the round robin (owner decision 2026-12-31). Someone away today still counts.
   * Null when nobody had it, or they have left Sales.
   */
  async previousCounsellor(db: Prisma.TransactionClient, phone: string, exceptLeadId?: string): Promise<{ userId: string; name: string; businessId: string } | null> {
    const digits = phone.replace(/\D/g, '');
    // Some old leads have letters for a number: without digits they would all look like one family.
    if (!digits) return null;
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "leads"
      WHERE REGEXP_REPLACE(primary_phone, '[^0-9]', '', 'g') = ${digits}
    `;
    const ids = rows.map((r) => r.id).filter((id) => id !== exceptLeadId);
    if (ids.length === 0) return null;
    const lead = await db.lead.findFirst({
      where: { id: { in: ids }, assignedToUser: { status: 'ACTIVE', userRoles: { some: { role: { code: { in: SALES_ROLES } } } } } },
      orderBy: { createdAt: 'desc' },
      select: { businessId: true, assignedToUserId: true, assignedToUser: { select: { email: true, employee: { select: { firstName: true, lastName: true } } } } },
    });
    if (!lead?.assignedToUserId) return null;
    const person = lead.assignedToUser?.employee;
    return { userId: lead.assignedToUserId, name: person ? `${person.firstName} ${person.lastName}`.trim() : lead.assignedToUser?.email ?? '', businessId: lead.businessId };
  }

  /**
   * A new enquiry from the website or an advert for a lead we already have. It stays with its counsellor. With no
   * counsellor who can take it, the family's previous one gets it, then the round robin.
   */
  async keepOwnerOnRepeat(tx: Prisma.TransactionClient, leadId: string, actorUserId: string): Promise<void> {
    const lead = await tx.lead.findUniqueOrThrow({ where: { id: leadId }, include: { assignedToUser: { select: { status: true, userRoles: { select: { role: { select: { code: true } } } } } } } });
    const owner = lead.assignedToUser;
    if (owner?.status === 'ACTIVE' && owner.userRoles.some((r) => SALES_ROLES.includes(r.role.code))) return;

    const previous = await this.previousCounsellor(tx, lead.primaryPhone, leadId);
    const next = previous?.userId ?? (await this.roundRobin.getNextAssignee(tx)).userId;
    if (!next) return;
    await tx.lead.update({ where: { id: leadId }, data: { assignedToUserId: next } });
    await tx.leadAssignmentHistory.create({
      data: {
        leadId,
        oldOwnerUserId: lead.assignedToUserId,
        newOwnerUserId: next,
        reason: 'Enquired again',
        assignmentType: previous ? 'REASSIGNMENT' : 'AUTOMATIC_ROUND_ROBIN',
        assignedByUserId: actorUserId,
      },
    });
    await this.audit.recordInTx(tx, { entityType: 'Lead', entityId: leadId, action: 'REASSIGN', actorUserId, oldValue: { assignedToUserId: lead.assignedToUserId }, newValue: { assignedToUserId: next } });
  }

  /** `owner` replaces the usual choice of owner (round robin, or the counsellor who adds the lead): used by the file import. */
  async create(
    dto: CreateLeadDto,
    actorUserId: string,
    hasReadAll: boolean,
    providedTx?: Prisma.TransactionClient,
    owner?: { pick: () => Promise<{ userId: string; assignmentType: LeadAssignmentType } | null>; reason: string },
  ) {
    const runInTx = providedTx ? (fn: (tx: Prisma.TransactionClient) => Promise<any>) => fn(providedTx) : this.prisma.$transaction.bind(this.prisma);

    const normalizedIncomingPhone = dto.primaryPhone.replace(/\D/g, '');
    const duplicateQuery = await (providedTx || this.prisma).$queryRaw<{ id: string }[]>`
      SELECT id FROM "leads"
      WHERE REGEXP_REPLACE(primary_phone, '[^0-9]', '', 'g') = ${normalizedIncomingPhone}
    `;

    const duplicateIds = duplicateQuery.map(d => d.id);

    const warnings: any[] = [];
    // Only a lead the system hands out goes back to the previous counsellor: not one a counsellor adds, a referral, or a file import.
    const previous = duplicateIds.length > 0 && hasReadAll && dto.source !== 'REFERRAL' && !owner
      ? await this.previousCounsellor((providedTx || this.prisma) as Prisma.TransactionClient, dto.primaryPhone)
      : null;
    if (duplicateIds.length > 0) {
      const existingLeads = await (providedTx || this.prisma).lead.findMany({
        where: { id: { in: duplicateIds } },
        select: {
          id: true,
          businessId: true,
          firstName: true,
          lastName: true,
          primaryPhone: true,
          status: true,
          createdAt: true,
          assignedToUserId: true,
          assignedToUser: {
            select: {
              employee: { select: { firstName: true, lastName: true } }
            }
          }
        }
      });

      warnings.push({
        type: 'DUPLICATE_PHONE',
        goesTo: previous?.name ?? null,
        message: existingLeads.length === 1 
          ? 'A lead with this primary phone already exists.' 
          : `${existingLeads.length} leads with this primary phone already exist.`,
        existingLeads: existingLeads.map(lead => {
          const hasAccess = hasReadAll || lead.assignedToUserId === actorUserId;
          if (hasAccess) {
            return {
              hasAccess: true,
              id: lead.id,
              businessId: lead.businessId,
              firstName: lead.firstName,
              lastName: lead.lastName,
              primaryPhone: lead.primaryPhone,
              status: lead.status,
              createdAt: lead.createdAt,
              ownerName: lead.assignedToUser?.employee ? `${lead.assignedToUser.employee.firstName} ${lead.assignedToUser.employee.lastName}` : 'Unassigned',
            };
          } else {
            return {
              hasAccess: false,
            };
          }
        })
      });

      if (!dto.continueAnyway) {
        return { duplicateFound: true, warnings };
      }
    }

    for (const student of dto.students ?? []) {
      const subjectIds = (student.requirements ?? []).map((r) => r.subjectId);
      if (new Set(subjectIds).size < subjectIds.length) throw new BadRequestException(`${student.firstName} has the same subject twice. Remove one.`);
    }

    const lead = await runInTx(async (tx: Prisma.TransactionClient) => {
      let assignedTo = hasReadAll ? null : actorUserId;
      let assignmentType = hasReadAll ? 'MANUAL_SALES_HEAD' : 'COUNSELLOR_SELF_CREATED';

      const isReferral = dto.source === 'REFERRAL';
      const shouldEnterRR = hasReadAll && !isReferral;

      if (owner) {
        const picked = await owner.pick();
        assignedTo = picked?.userId ?? null;
        assignmentType = picked?.assignmentType ?? 'MANUAL_SALES_HEAD';
      } else if (shouldEnterRR && previous) {
        assignedTo = previous.userId;
        assignmentType = 'REASSIGNMENT';
      } else if (shouldEnterRR) {
        const nextUser = await this.roundRobin.getNextAssignee(tx);
        if (nextUser.userId) {
          assignedTo = nextUser.userId;
          assignmentType = 'AUTOMATIC_ROUND_ROBIN';
        }
      } else if (isReferral) {
        assignmentType = 'REFERRAL';
      }

      const businessId = await this.idGen.nextIdInTx(tx, 'LED');
      const { channel, campaign, externalCampaignId, externalLeadId, students, continueAnyway, ...leadData } = dto;

      const newLead = await tx.lead.create({
        data: {
          businessId,
          ...leadData,
          assignedToUserId: assignedTo,
          createdByUserId: actorUserId,
          creationChannel: hasReadAll ? 'SALES_HEAD' : 'SALES_COUNSELLOR',
        },
      });

      if (students && students.length > 0) {
        for (const stuDto of students) {
          const stuBusinessId = await this.idGen.nextIdInTx(tx, 'STU');
          const { requirements, ...stuData } = stuDto;

          const newStudent = await tx.student.create({
            data: {
              businessId: stuBusinessId,
              leadId: newLead.id,
              ...stuData,
            },
          });

          await this.audit.recordInTx(tx, {
            entityType: 'Student',
            entityId: newStudent.id,
            action: 'CREATE',
            actorUserId: actorUserId,
            newValue: newStudent,
          });

          if (requirements && requirements.length > 0) {
            for (const reqDto of requirements) {
              const reqBusinessId = await this.idGen.nextIdInTx(tx, 'RQT');
              const newReq = await tx.requirement.create({
                data: {
                  businessId: reqBusinessId,
                  studentId: newStudent.id,
                  ...reqDto,
                },
              });

              await this.audit.recordInTx(tx, {
                entityType: 'Requirement',
                entityId: newReq.id,
                action: 'CREATE',
                actorUserId: actorUserId,
                newValue: newReq,
              });
            }
          }
        }
      }

      if (channel || campaign || externalCampaignId || externalLeadId) {
        await tx.marketingAttribution.create({
          data: {
            leadId: newLead.id,
            channel,
            campaign,
            externalCampaignId,
            externalLeadId,
          }
        });
      }

      await tx.leadStatusHistory.create({
        data: {
          leadId: newLead.id,
          newStatus: LeadStatus.NEW,
          reason: 'Initial creation',
          changedByUserId: actorUserId,
        },
      });

      if (assignedTo) {
        await tx.leadAssignmentHistory.create({
          data: {
            leadId: newLead.id,
            newOwnerUserId: assignedTo,
            reason: owner?.reason ?? (assignmentType === 'REASSIGNMENT' ? `Enquired again, already with this counsellor on ${previous!.businessId}` : 'Auto-assigned on creation'),
            assignmentType: assignmentType as any,
            assignedByUserId: actorUserId,
          },
        });
      }

      await this.audit.recordInTx(tx, {
        entityType: 'Lead',
        entityId: newLead.id,
        action: 'CREATE',
        actorUserId,
        newValue: newLead,
      });

      return newLead;
    });

    // Inside someone else's transaction the lead is not saved yet: the caller sends the alert.
    if (!providedTx) await this.alerts?.leadOwned(lead.id, actorUserId);
    return { lead, warnings, duplicateFound: false };
  }

  /** For a lead created inside another service's transaction, once that is saved. */
  async tellOwner(leadId: string, actorUserId: string): Promise<void> {
    await this.alerts?.leadOwned(leadId, actorUserId);
  }

  async tellEnquiredAgain(leadId: string): Promise<void> {
    await this.alerts?.leadEnquiredAgain(leadId);
  }

  async findAll(query: LeadQueryDto, userId: string, hasReadAll: boolean) {
    if (!hasReadAll && !userId) {
      throw new ForbiddenException('Sign in again to continue.');
    }

    const where: Prisma.LeadWhereInput = {
      isArchived: query.isArchived ?? false,
    };

    // Ownership is part of the database predicate. A missing user id must not
    // drop the filter, and a client assignee filter cannot widen it.
    if (!hasReadAll) {
      // The Demo team also sees the families it works on (lead.work.demo); everyone else only their own leads.
      const demoWhere = demoTeamLeadWhere(userId, await this.permissionsOf(userId));
      if (demoWhere) where.OR = [{ assignedToUserId: userId }, demoWhere];
      else where.assignedToUserId = userId;
    } else if (query.assignedToUserId !== undefined) {
      // Allow Sales Head to filter by assignee, including null
      where.assignedToUserId = query.assignedToUserId === 'null' ? null : query.assignedToUserId;
    }

    if (query.status) where.status = query.status;
    if (query.source) where.source = query.source;
    if (query.isReferral) where.source = 'REFERRAL';
    if (query.hasMarketingAttribution) {
      where.marketingAttribution = { isNot: null };
    }

    if (query.classification) {
      where.currentClassification = query.classification as any;
    }

    if (query.followUpState) {
      if (query.followUpState === 'NONE') {
        where.followUps = {
          none: {
            status: { in: ['SCHEDULED', 'OVERDUE'] }
          }
        };
      } else if (query.followUpState === 'OVERDUE') {
        where.followUps = {
          some: {
            OR: [
              { status: 'OVERDUE' },
              { status: 'SCHEDULED', scheduledAt: { lt: new Date() } }
            ]
          }
        };
      } else if (query.followUpState === 'SCHEDULED') {
        where.followUps = {
          some: {
            status: 'SCHEDULED',
            scheduledAt: { gte: new Date() }
          }
        };
      } else {
        where.followUps = {
          some: {
            status: query.followUpState as any
          }
        };
      }
    }

    if (query.search) {
      const searchTerms = query.search.trim().split(/\s+/).filter(Boolean);
      if (searchTerms.length > 0) {
        where.AND = searchTerms.map(term => ({
          OR: [
            { firstName: { contains: term, mode: 'insensitive' as const } },
            { lastName: { contains: term, mode: 'insensitive' as const } },
            { primaryPhone: { contains: term } },
            { students: { some: { firstName: { contains: term, mode: 'insensitive' as const } } } },
            { students: { some: { lastName: { contains: term, mode: 'insensitive' as const } } } },
          ]
        }));
      }
    }

    // Date range filter on createdAt, in India days
    if (query.dateFrom || query.dateTo) {
      const dateFilter: Prisma.DateTimeFilter = {};
      if (query.dateFrom) {
        dateFilter.gte = indiaDayRange(query.dateFrom).start;
      }
      if (query.dateTo) {
        // Include the full end day (up to 23:59:59)
        dateFilter.lte = indiaDayRange(query.dateTo).end;
      }
      where.createdAt = dateFilter;
    }

    const limit = query.limit ?? 20;
    const take = Math.min(limit + 1, 101);

    const total = query.page ? await this.prisma.lead.count({ where }) : undefined;
    const items = await this.prisma.lead.findMany({
      where,
      take,
      ...pageStart(query, limit),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], // Newest first; the id keeps leads imported together in one order across pages
      include: {
        assignedToUser: {
          select: {
            id: true,
            email: true,
            employee: { select: { firstName: true, lastName: true } }
          }
        },
        students: { select: { id: true, firstName: true, lastName: true, currentGrade: true, enrollmentState: true } },
        // The list's "Next follow-up" column: the earliest follow-up still open (scheduled or overdue).
        followUps: {
          where: { status: { in: ['SCHEDULED', 'OVERDUE'] } },
          orderBy: { scheduledAt: 'asc' },
          take: 1,
          select: { scheduledAt: true },
        },
      }
    });

    const hasNextPage = items.length > limit;
    const data = (hasNextPage ? items.slice(0, limit) : items).map(({ followUps, ...lead }: any) => ({
      ...lead,
      nextFollowUpAt: followUps?.[0]?.scheduledAt ?? null,
    }));
    const nextCursor = hasNextPage && data.length > 0 ? encodeCursor(data[data.length - 1].id) : null;

    return { data, pagination: { nextCursor, hasNextPage, limit, total } };
  }

  async findOne(id: string, userId: string, hasReadAll: boolean) {
    const access = await this.checkOwnership(id, userId, hasReadAll);
    const found = await this.findOneFull(id);
    const lead = found && {
      ...found,
      demoBookings: found.demoBookings?.map(onlyWritten),
      students: found.students?.map((s) => ({ ...s, demoBookings: s.demoBookings?.map(onlyWritten) })),
    };
    // The Demo team works on the family's details and demos; invoices, sales notes, follow-ups and marketing stay with Sales.
    if (lead && access === 'DEMO_TEAM') {
      return { ...lead, invoices: [], salesNotes: [], followUps: [], marketingAttribution: null, marketingInteractions: [] };
    }
    if (!lead) return lead;
    const paymentPending = lead.status === LeadStatus.ENROLLED && (await leadsWithPaymentPending(this.prisma, [id])).has(id);
    return { ...lead, paymentPending };
  }

  private findOneFull(id: string) {
    return this.prisma.lead.findUnique({
      where: { id },
      include: {
        assignedToUser: {
          select: {
            id: true,
            email: true,
            employee: { select: { firstName: true, lastName: true } }
          }
        },
        students: { 
          include: { 
            requirements: { include: { subject: true, grade: true, curriculum: true } },
            // When the child enrolled: a subject added later can still get a demo.
            enrollmentHandover: { select: { createdAt: true, enrolledUnpaidAt: true } },
            demos: {
              include: {
                subject: true,
                grade: true,
                curriculum: true,
                tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
                feedback: true,
                rescheduleHistory: { orderBy: { rescheduledAt: 'desc' } },
              },
              orderBy: { scheduledAt: 'desc' },
            },
            demoBookings: {
              include: {
                coordinator: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
                bookedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
                parentConfirmedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
                sessions: {
                  include: {
                    subject: true,
                    grade: true,
                    curriculum: true,
                    requirement: true,
                    tutorAssignments: {
                      include: {
                        tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
                      },
                      orderBy: { assignmentSequence: 'asc' },
                    },
                    exceptions: true,
                  },
                  orderBy: { sessionOrder: 'asc' },
                },
                feedbackRecord: true,
                roadmap: true,
                academicPlan: true,
                rescheduleHistory: { orderBy: { rescheduledAt: 'desc' } },
              },
              orderBy: { scheduledDate: 'desc' },
            },
          } 
        },
        demoBookings: {
          include: {
            student: { select: { id: true, firstName: true, lastName: true } },
            coordinator: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
            bookedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
            parentConfirmedByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
            sessions: {
              include: {
                subject: true,
                grade: true,
                curriculum: true,
                requirement: true,
                tutorAssignments: {
                  include: {
                    tutor: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
                  },
                  orderBy: { assignmentSequence: 'asc' },
                },
                exceptions: true,
              },
              orderBy: { sessionOrder: 'asc' },
            },
            feedbackRecord: true,
            roadmap: true,
            academicPlan: true,
            rescheduleHistory: { orderBy: { rescheduledAt: 'desc' } },
          },
          orderBy: { scheduledDate: 'desc' },
        },
        invoices: {
          include: {
            student: { select: { id: true, firstName: true, lastName: true } },
            lineItems: true,
            installments: { orderBy: { sequence: 'asc' } },
            payments: { where: { status: 'SUCCESS' }, include: { receipt: true }, orderBy: { receivedAt: 'desc' } },
          },
          orderBy: { createdAt: 'desc' },
        },
        statusHistory: { orderBy: { changedAt: 'desc' } },
        assignmentHistory: { orderBy: { assignedAt: 'desc' } },
        salesNotes: { orderBy: { createdAt: 'desc' }, include: { createdByUser: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } } },
        followUps: { orderBy: { createdAt: 'desc' }, include: { rescheduleHistory: { orderBy: { rescheduledAt: 'asc' } }, createdByUser: { select: { id: true, employee: { select: { firstName: true, lastName: true } } } }, completedByUser: { select: { id: true, employee: { select: { firstName: true, lastName: true } } } } } },
        marketingAttribution: true,
        marketingInteractions: { where: { isOriginal: true }, take: 1 },
      },
    });
  }

  async update(id: string, dto: UpdateLeadDto, userId: string, hasReadAll: boolean) {
    const access = await this.checkOwnership(id, userId, hasReadAll);
    // The Demo team keeps the family's names and numbers up to date; where the lead came from stays with Sales.
    if (access === 'DEMO_TEAM' && dto.source !== undefined) {
      throw new ForbiddenException('Only Sales can change where a lead came from');
    }

    const oldLead = await this.prisma.lead.findUnique({ where: { id } });
    if (hasIncompleteNewPhone(dto, oldLead)) throw new BadRequestException(INCOMPLETE_PHONE_MESSAGE);

    const newLead = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // The family's details lock once every child is handed over to Mentoring; while a sibling is still with Sales or
      // in demos they stay editable (owner decision 2026-12-11).
      await tx.$executeRaw`SELECT 1 FROM leads WHERE id = ${id} FOR UPDATE`;
      const [students, handedOver] = await Promise.all([
        tx.student.count({ where: { leadId: id } }),
        tx.enrollmentHandover.count({ where: { student: { leadId: id } } }),
      ]);
      if (students > 0 && handedOver >= students) {
        throw new ForbiddenException('Every child of this family has been handed over to Mentoring. The family details are now updated in Mentoring.');
      }

      const updated = await tx.lead.update({
        where: { id },
        data: dto,
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Lead',
        entityId: id,
        action: 'UPDATE',
        actorUserId: userId,
        oldValue: oldLead as any,
        newValue: updated,
      });

      return updated;
    });

    return newLead;
  }

  async updateStatus(id: string, dto: UpdateLeadStatusDto, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(id, userId, hasReadAll);

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const oldLead = await tx.lead.findUniqueOrThrow({ where: { id } });

      // Owner rules (2026-12-12). Demo Booked / Demo Completed follow the demos themselves, so they cannot be picked by hand.
      if (SYSTEM_ONLY_LEAD_STATUSES.includes(dto.status) && dto.status !== oldLead.status) {
        throw new BadRequestException('Demo Booked and Demo Completed are set automatically when a demo is booked or completed.');
      }
      // Paid is no longer a lead stage (owner decision 2026-12-31): payments are followed in Finance and an enrolled lead stays Enrolled.
      if (dto.status === LeadStatus.PAID && oldLead.status !== LeadStatus.PAID) {
        throw new BadRequestException('Paid is no longer a lead status. Use Enrolled.');
      }
      if (dto.cancelOpenDemos && !CLOSED_LEAD_STATUSES.includes(dto.status)) {
        throw new BadRequestException('Open demos are cancelled together with the lead only when it is closed as Lost, Not Interested or Junk.');
      }
      // Enrolled hands the student to Mentoring, so it needs at least one completed demo for the family.
      if (dto.status === LeadStatus.ENROLLED && oldLead.status !== LeadStatus.ENROLLED) {
        const completedDemos = await tx.demo.count({ where: { student: { leadId: id }, status: DemoStatus.COMPLETED } });
        if (completedDemos === 0) {
          throw new BadRequestException('A lead can be enrolled only after at least one of its demos is completed.');
        }
      }

      if (OPEN_ACTIVATION_STATUSES.includes(oldLead.status)) {
        await this.mentoringHandover.assertCanLeaveEnrolled(tx, id, dto.status);
      }

      let newAssignedTo = oldLead.assignedToUserId;
      let didReassign = false;

      if ((oldLead.status === 'NOT_INTERESTED' || oldLead.status === 'LOST') && dto.status !== 'NOT_INTERESTED' && dto.status !== 'LOST') {
        if (newAssignedTo) {
          const cs = await tx.roundRobinCounsellorState.findUnique({ where: { userId: newAssignedTo } });
          const userObj = await tx.user.findUnique({ where: { id: newAssignedTo } });
          
          const isEligible = cs?.isEligible && cs?.dailyState === 'ACTIVE' && userObj?.status === 'ACTIVE';
          if (!isEligible) {
            newAssignedTo = null;
            didReassign = true;
          }
        }
      }

      const updated = await tx.lead.update({
        where: { id, status: oldLead.status },
        data: { 
          status: dto.status,
          ...(didReassign ? { assignedToUserId: null } : {})
        },
      });

      if (didReassign) {
        await tx.leadAssignmentHistory.create({
          data: {
            leadId: id,
            oldOwnerUserId: oldLead.assignedToUserId,
            newOwnerUserId: null,
            reason: 'Reopened lead but previous owner ineligible',
            assignmentType: 'REOPENED',
            assignedByUserId: userId,
          },
        });
      }

      await tx.leadStatusHistory.create({
        data: {
          leadId: id,
          oldStatus: oldLead.status,
          newStatus: dto.status,
          reason: dto.reason,
          note: dto.note,
          changedByUserId: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Lead',
        entityId: id,
        action: 'STATUS_CHANGE',
        actorUserId: userId,
        oldValue: oldLead,
        newValue: updated,
      });

      if (dto.cancelOpenDemos) {
        if (!this.demos) throw new Error('DemoService is needed to cancel open demos');
        await this.demos.cancelOpenDemosForLead(tx, id, userId, `Lead closed: ${dto.reason}`);
      }

      // Sales enrollment hands the student(s) over to Mentoring in the same transaction, so a lead is
      // never ENROLLED without its handover. Only ENROLLED triggers this (PAID never does). Idempotent.
      if (dto.status === HANDOVER_TRIGGER_STATUS) {
        // Before any payment too: that child then gets 3 hours of classes (owner decision 2026-12-30).
        await this.mentoringHandover.ensureHandoverInTx(tx, id, userId, { allowUnpaid: true });
      }

      return updated;
    });
  }

  async getMentoringHandoverStatus(id: string, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(id, userId, hasReadAll);
    return this.mentoringHandover.getStatusForLead(id);
  }

  async retryMentoringHandover(id: string, userId: string) {
    return this.mentoringHandover.retryForLead(id, userId);
  }

  async reassign(id: string, dto: ReassignLeadDto, userId: string) {
    // Only SALES_HEAD (lead.reassign) can call this, so we don't need checkOwnership (they have read-all).
    // The controller should guard this with 'lead.reassign'.
    const updated = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const oldLead = await tx.lead.findUniqueOrThrow({ where: { id } });

      const updated = await tx.lead.update({
        where: { id },
        data: { assignedToUserId: dto.assignedToUserId },
      });

      await tx.leadAssignmentHistory.create({
        data: {
          leadId: id,
          oldOwnerUserId: oldLead.assignedToUserId,
          newOwnerUserId: dto.assignedToUserId,
          reason: dto.reason,
          assignedByUserId: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Lead',
        entityId: id,
        action: 'REASSIGN',
        actorUserId: userId,
        oldValue: oldLead,
        newValue: updated,
      });

      return updated;
    });
    await this.alerts?.leadOwned(id, userId);
    return updated;
  }

  async setArchive(id: string, isArchived: boolean, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(id, userId, hasReadAll);
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const oldLead = await tx.lead.findUniqueOrThrow({ where: { id } });
      if (isArchived && OPEN_ACTIVATION_STATUSES.includes(oldLead.status)) {
        throw new BadRequestException('An enrolled lead cannot be archived.');
      }

      const updated = await tx.lead.update({
        // The status is checked again on save: the lead may have been enrolled just now.
        where: { id, status: oldLead.status },
        data: {
          isArchived,
          archivedAt: isArchived ? new Date() : null,
          archivedByUserId: isArchived ? userId : null,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Lead',
        entityId: id,
        action: isArchived ? 'ARCHIVE' : 'UNARCHIVE',
        actorUserId: userId,
      });

      return updated;
    });
  }

  async reopen(id: string, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(id, userId, hasReadAll);
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const oldLead = await tx.lead.findUniqueOrThrow({ where: { id } });
      
      if (oldLead.status !== 'LOST' && oldLead.status !== 'NOT_INTERESTED' && !oldLead.isArchived) {
        throw new ForbiddenException('This lead is not closed, so it does not need to be reopened.');
      }

      let newOwnerId = oldLead.assignedToUserId;
      let assignmentType = null;
      let reason = 'Reopened lead';

      if (newOwnerId) {
        const owner = await tx.user.findUnique({
          where: { id: newOwnerId }
        });
        const ownerState = await tx.roundRobinCounsellorState.findUnique({
          where: { userId: newOwnerId }
        });
        
        if (!owner || owner.status !== 'ACTIVE' || (ownerState && ownerState.dailyState !== 'ACTIVE')) {
          newOwnerId = null;
          assignmentType = 'REOPENED';
          reason = 'Reopened lead, previous owner inactive/ineligible';
        }
      }

      const updated = await tx.lead.update({
        where: { id },
        data: {
          status: 'NEW',
          isArchived: false,
          archivedAt: null,
          archivedByUserId: null,
          assignedToUserId: newOwnerId
        },
      });

      if (assignmentType) {
        await tx.leadAssignmentHistory.create({
          data: {
            leadId: id,
            oldOwnerUserId: oldLead.assignedToUserId,
            newOwnerUserId: newOwnerId,
            reason,
            assignmentType: 'REOPENED',
            assignedByUserId: userId,
          },
        });
      }

      await tx.leadStatusHistory.create({
        data: {
          leadId: id,
          oldStatus: oldLead.status,
          newStatus: 'NEW',
          reason: 'Lead reopened',
          changedByUserId: userId,
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'Lead',
        entityId: id,
        action: 'REOPEN',
        actorUserId: userId,
        oldValue: oldLead,
        newValue: updated,
      });

      return updated;
    });
  }

  // --- Sales Notes ---
  async createNote(leadId: string, dto: CreateSalesNoteDto, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(leadId, userId, hasReadAll);
    
    // Explicitly NO AUDIT RECORD for sales notes
    return this.prisma.salesNote.create({
      data: {
        leadId,
        content: dto.content,
        createdByUserId: userId,
      },
    });
  }

  async updateNote(leadId: string, noteId: string, dto: UpdateSalesNoteDto, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(leadId, userId, hasReadAll);

    const note = await this.prisma.salesNote.findUnique({ where: { id: noteId, leadId } });
    if (!note) throw new NotFoundException('Note not found');
    if (note.createdByUserId !== userId && !hasReadAll) {
      throw new ForbiddenException('You can only change your own notes.');
    }

    return this.prisma.salesNote.update({
      where: { id: noteId },
      data: dto,
    });
  }

  async deleteNote(leadId: string, noteId: string, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(leadId, userId, hasReadAll);

    const note = await this.prisma.salesNote.findUnique({ where: { id: noteId, leadId } });
    if (!note) throw new NotFoundException('Note not found');
    if (note.createdByUserId !== userId && !hasReadAll) {
      throw new ForbiddenException('You can only delete your own notes.');
    }

    await this.prisma.salesNote.delete({ where: { id: noteId } });
  }

  async getAssignmentHistory(id: string, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(id, userId, hasReadAll);
    const history = await this.prisma.leadAssignmentHistory.findMany({
      where: { leadId: id },
      orderBy: { assignedAt: 'desc' },
      include: {
        newOwner: { include: { employee: true } },
        oldOwner: { include: { employee: true } },
        assignedByUser: { include: { employee: true } },
      }
    });

    // Map to a format similar to what the UI expected from DistributionEvent
    return {
      data: history.map(h => ({
        id: h.id,
        assignmentMethod: h.assignmentType,
        isReassignment: !!h.oldOwnerUserId,
        assignedAt: h.assignedAt,
        reason: h.reason,
        assignedByUser: h.assignedByUser?.employee
          ? `${h.assignedByUser.employee.firstName} ${h.assignedByUser.employee.lastName}`
          : h.assignedByUser?.email || 'System',
        oldOwner: h.oldOwner ? {
          employee: {
            firstName: h.oldOwner.employee?.firstName || '',
            lastName: h.oldOwner.employee?.lastName || ''
          }
        } : null,
        newOwner: h.newOwner ? {
          employee: {
            firstName: h.newOwner.employee?.firstName || '',
            lastName: h.newOwner.employee?.lastName || ''
          }
        } : null,
      })),
      pagination: { hasNextPage: false, nextCursor: null, limit: 50 }
    };
  }

  async getStatusHistory(id: string, userId: string, hasReadAll: boolean) {
    await this.checkOwnership(id, userId, hasReadAll);
    const history = await this.prisma.leadStatusHistory.findMany({
      where: { leadId: id },
      orderBy: { changedAt: 'desc' },
      include: {
        changedByUser: { include: { employee: true } },
      },
    });
    return history.map(h => ({
      id: h.id,
      oldStatus: h.oldStatus,
      newStatus: h.newStatus,
      reason: h.reason,
      note: h.note,
      changedAt: h.changedAt,
      changedBy: h.changedByUser?.employee
        ? `${h.changedByUser.employee.firstName} ${h.changedByUser.employee.lastName}`
        : h.changedByUser?.email || 'System',
    }));
  }

  async getTimeline(id: string, userId: string, hasReadAll: boolean) {
    const access = await this.checkOwnership(id, userId, hasReadAll);
    const lead = await this.prisma.lead.findUnique({
      where: { id },
      include: {
        students: { include: { demos: true } },
        invoices: true,
        followUps: true
      }
    });
    if (!lead) return [];

    const entityIds = [id]; // Lead
    lead.students.forEach(s => {
      entityIds.push(s.id); // Student
      s.demos.forEach(d => entityIds.push(d.id)); // Demo
    });
    // Invoices and follow-ups are Sales and Finance work; the Demo team's timeline leaves them out.
    if (access === 'SALES') {
      lead.invoices.forEach(inv => entityIds.push(inv.id)); // Invoice
      lead.followUps.forEach(f => entityIds.push(f.id)); // FollowUp
    }

    const events = await this.prisma.auditEvent.findMany({
      where: {
        OR: [
          { entityId: { in: entityIds } },
          {
            entityType: 'Student',
            action: 'DELETE',
            metadata: { path: ['leadId'], equals: id },
          },
        ],
      },
      orderBy: { timestamp: 'desc' },
      include: { actor: { include: { employee: true } } }
    });

    return events.map(ev => ({
      id: ev.id,
      type: ev.action,
      occurredAt: ev.timestamp,
      actor: ev.actor?.employee ? `${ev.actor.employee.firstName} ${ev.actor.employee.lastName}` : ev.actor?.username || 'System',
      metadata: ev.newValue,
      entityType: ev.entityType
    }));
  }
}
