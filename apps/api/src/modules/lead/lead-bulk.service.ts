import { BadRequestException, ConflictException, Injectable, Logger, Optional } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { AlertsService } from '../notification/alerts.service';
import { RoundRobinService } from '../round-robin/round-robin.service';

import { BulkAssignDto, ImportLeadRowDto, ImportLeadsDto } from './dto/lead-bulk.dto';
import { LeadService, SALES_ROLES } from './lead.service';

const NO_ROUND_ROBIN = 'The round robin is paused or nobody in it is available. Choose a person instead.';

export type ImportRowResult =
  | { status: 'ADDED'; leadId: string; businessId: string }
  | { status: 'DUPLICATE' }
  | { status: 'FAILED'; message: string };

@Injectable()
export class LeadBulkService {
  private readonly logger = new Logger(LeadBulkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly roundRobin: RoundRobinService,
    private readonly leads: LeadService,
    @Optional() private readonly alerts?: AlertsService,
  ) {}

  private async assertSalesPerson(userId: string | undefined): Promise<void> {
    const person = userId && (await this.prisma.user.findFirst({
      where: { id: userId, status: 'ACTIVE', userRoles: { some: { role: { code: { in: SALES_ROLES } } } } },
      select: { id: true },
    }));
    if (!person) throw new BadRequestException('Leads can only go to someone active in the Sales team');
  }

  /**
   * Gives many leads to one person, or shares them by the round robin. All or none. In the round robin, a lead without
   * an owner whose family already has a counsellor goes to that counsellor and uses no turn.
   */
  async assign(dto: BulkAssignDto, actorUserId: string) {
    if (dto.assign === 'PERSON') await this.assertSalesPerson(dto.assignedToUserId);

    const given: Array<{ leadId: string; userId: string }> = [];
    const done = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const found = await tx.lead.findMany({ where: { id: { in: dto.leadIds }, isArchived: false } });
      const byId = new Map(found.map((l) => [l.id, l]));
      const result = { assigned: 0, unchanged: 0, notFound: 0 };

      for (const id of dto.leadIds) {
        const lead = byId.get(id);
        if (!lead) { result.notFound++; continue; }
        const previous = dto.assign === 'ROUND_ROBIN' && !lead.assignedToUserId ? await this.leads.previousCounsellor(tx, lead.primaryPhone, id) : null;
        const next = previous?.userId ?? (dto.assign === 'PERSON' ? dto.assignedToUserId! : (await this.roundRobin.getNextAssignee(tx)).userId);
        if (!next) throw new ConflictException(NO_ROUND_ROBIN);
        if (next === lead.assignedToUserId) { result.unchanged++; continue; }

        const updated = await tx.lead.update({ where: { id }, data: { assignedToUserId: next } });
        await tx.leadAssignmentHistory.create({
          data: {
            leadId: id,
            oldOwnerUserId: lead.assignedToUserId,
            newOwnerUserId: next,
            reason: dto.reason?.trim() || (previous ? `Enquired again, already with this counsellor on ${previous.businessId}` : null),
            assignmentType: previous ? 'REASSIGNMENT' : dto.assign === 'PERSON' ? 'MANUAL_SALES_HEAD' : 'AUTOMATIC_ROUND_ROBIN',
            assignedByUserId: actorUserId,
          },
        });
        await this.audit.recordInTx(tx, { entityType: 'Lead', entityId: id, action: 'REASSIGN', actorUserId, oldValue: lead, newValue: updated });
        given.push({ leadId: id, userId: next });
        result.assigned++;
      }
      return result;
    }, { maxWait: 10_000, timeout: 60_000 });
    await this.alerts?.leadsOwned(given, actorUserId);
    return done;
  }

  /** The leads that already have one of these numbers, archived ones too: the same check as adding one lead. */
  async findExisting(phones: string[]) {
    const digits = [...new Set(phones.map((p) => p.replace(/\D/g, '')).filter(Boolean))];
    if (digits.length === 0) return [];
    return this.prisma.$queryRaw<{ phone: string; leadId: string; businessId: string }[]>`
      SELECT DISTINCT ON (1) REGEXP_REPLACE(primary_phone, '[^0-9]', '', 'g') AS "phone", id AS "leadId", business_id AS "businessId"
      FROM "leads"
      WHERE REGEXP_REPLACE(primary_phone, '[^0-9]', '', 'g') = ANY(${digits})
      ORDER BY 1, created_at DESC
    `;
  }

  /**
   * Adds the leads one by one, each in its own transaction, so a bad line stops only itself. A number that already
   * has a lead is skipped, which also makes it safe to send the same file again.
   */
  async import(dto: ImportLeadsDto, actorUserId: string): Promise<{ results: ImportRowResult[] }> {
    if (dto.assign === 'PERSON') await this.assertSalesPerson(dto.assignedToUserId);

    const results: ImportRowResult[] = [];
    const given: Array<{ leadId: string; userId: string }> = [];
    for (const raw of dto.rows) {
      const row = plainToInstance(ImportLeadRowDto, raw);
      const [problem] = await validate(row, { whitelist: true });
      if (problem) {
        results.push({ status: 'FAILED', message: Object.values(problem.constraints ?? {})[0] ?? 'This line is not valid' });
        continue;
      }
      try {
        const { result, ownerId } = await this.importRow(row, dto, actorUserId);
        results.push(result);
        if (result.status === 'ADDED' && ownerId) given.push({ leadId: result.leadId, userId: ownerId });
      } catch (e) {
        // Nobody to give leads to. Refuse at the start; once some lines are in, report the rest as not added.
        if (e instanceof ConflictException) {
          if (!results.some((r) => r.status === 'ADDED')) throw e;
          results.push({ status: 'FAILED', message: NO_ROUND_ROBIN });
          continue;
        }
        this.logger.error(`Lead import line failed: ${e instanceof Error ? e.message : String(e)}`);
        results.push({ status: 'FAILED', message: 'Could not be saved. Try this line again.' });
      }
    }
    await this.alerts?.leadsOwned(given, actorUserId);
    return { results };
  }

  private importRow(row: ImportLeadRowDto, dto: ImportLeadsDto, actorUserId: string): Promise<{ result: ImportRowResult; ownerId?: string | null }> {
    return this.prisma.$transaction(async (tx: PrismaTxClient): Promise<{ result: ImportRowResult; ownerId?: string | null }> => {
      const { studentName, note, ...lead } = row;
      // The owner is picked only after the duplicate check, so a skipped line uses no round robin turn.
      const saved = await this.leads.create(
        { ...lead, ...(studentName ? { students: [{ firstName: studentName }] } : {}) },
        actorUserId,
        true,
        tx,
        {
          pick: async () => {
            if (dto.assign === 'NOBODY') return null;
            if (dto.assign === 'PERSON') return { userId: dto.assignedToUserId!, assignmentType: 'MANUAL_SALES_HEAD' };
            const next = await this.roundRobin.getNextAssignee(tx);
            if (!next.userId) throw new ConflictException(NO_ROUND_ROBIN);
            return { userId: next.userId, assignmentType: 'AUTOMATIC_ROUND_ROBIN' };
          },
          reason: 'Imported from a file',
        },
      );
      if (saved.duplicateFound) return { result: { status: 'DUPLICATE' } };
      if (note) await tx.salesNote.create({ data: { leadId: saved.lead.id, content: note, createdByUserId: actorUserId } });
      return { result: { status: 'ADDED', leadId: saved.lead.id, businessId: saved.lead.businessId }, ownerId: saved.lead.assignedToUserId };
    }, { maxWait: 10_000, timeout: 20_000 });
  }
}
