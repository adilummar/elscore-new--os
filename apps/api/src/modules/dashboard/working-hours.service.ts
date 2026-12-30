import { BadRequestException, Injectable } from '@nestjs/common';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { INDIA_TIMEZONE } from '../../common/time/business-time';
import { clockMinutes, type WorkingPolicy } from '../mentoring/mentoring-sla';

import { WorkingHoursDto } from './dto/working-hours.dto';

/** Used until the CEO or HR saves other hours (owner decision 2026-12-31). */
export const STANDARD_HOURS = { startTime: '09:00', endTime: '17:00', workingDays: [1, 2, 3, 4, 5, 6] };

const ID = 'default';
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/**
 * The hours in which Delayed Contact counts, in India time. Kept apart from GlobalWorkingSchedule on purpose: the time zone
 * saved there also places every Mentoring class on the clock, so changing it moves classes.
 */
@Injectable()
export class WorkingHoursService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get() {
    const row = await this.prisma.contactWorkingHours.findUnique({ where: { id: ID } });
    return row ? { startTime: row.startTime, endTime: row.endTime, workingDays: row.workingDays } : STANDARD_HOURS;
  }

  async policy(): Promise<WorkingPolicy> {
    const hours = await this.get();
    return {
      start: clockMinutes(hours.startTime) as number,
      end: clockMinutes(hours.endTime) as number,
      timeZone: INDIA_TIMEZONE,
      offDays: EVERY_DAY.filter((day) => !hours.workingDays.includes(day)),
    };
  }

  async save(dto: WorkingHoursDto, actorUserId: string) {
    if ((clockMinutes(dto.endTime) as number) <= (clockMinutes(dto.startTime) as number)) {
      throw new BadRequestException('The end time must be after the start time.');
    }
    const next = { startTime: dto.startTime, endTime: dto.endTime, workingDays: [...dto.workingDays].sort((a, b) => a - b) };
    const before = await this.get();
    await this.prisma.$transaction(async (tx) => {
      const data = { ...next, updatedByUserId: actorUserId };
      await tx.contactWorkingHours.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
      await this.audit.recordInTx(tx, { entityType: 'ContactWorkingHours', entityId: ID, action: 'WORKING_HOURS_CHANGED', actorUserId, oldValue: before, newValue: next });
    });
    return next;
  }
}
