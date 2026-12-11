import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

export const MEETING_PLATFORMS = ['GOOGLE_MEET', 'ZOOM', 'TEAMS', 'OTHER'] as const;
export const DEMO_MEETING_LINK_MANAGE = 'demo.meeting_link.manage';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateDemoMeetingLinkDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Give the link a name, for example Link 1.' })
  @MaxLength(80)
  name!: string;

  @Transform(trim)
  @IsString()
  @IsUrl({ require_protocol: true, protocols: ['https', 'http'] }, { message: 'Enter the full meeting link, starting with https://' })
  @MaxLength(500)
  url!: string;

  @IsOptional()
  @IsIn(MEETING_PLATFORMS)
  platform?: (typeof MEETING_PLATFORMS)[number];
}

export class UpdateDemoMeetingLinkDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Give the link a name, for example Link 1.' })
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsUrl({ require_protocol: true, protocols: ['https', 'http'] }, { message: 'Enter the full meeting link, starting with https://' })
  @MaxLength(500)
  url?: string;

  @IsOptional()
  @IsIn(MEETING_PLATFORMS)
  platform?: (typeof MEETING_PLATFORMS)[number];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** The platform a link belongs to, from its address; the chosen platform when the address does not say. */
export function platformOf(url: string, chosen?: string): string {
  if (url.includes('meet.google.com')) return 'GOOGLE_MEET';
  if (url.includes('zoom.us')) return 'ZOOM';
  if (url.includes('teams.microsoft.com') || url.includes('teams.live.com')) return 'TEAMS';
  return chosen ?? 'OTHER';
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Saved meeting links (Link 1, Link 2, ...). The Demo Head adds, edits and switches them off; the Demo team picks one when
 * sharing a demo's link. Every change is audited. A demo keeps its own copy of the URL, so past demos never change.
 */
@Injectable()
export class DemoMeetingLinkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(includeInactive: boolean) {
    const rows = await this.prisma.demoMeetingLink.findMany({ where: includeInactive ? {} : { isActive: true } });
    return rows.sort((a, b) => Number(b.isActive) - Number(a.isActive) || byName(a, b));
  }

  async create(dto: CreateDemoMeetingLinkDto, userId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await this.assertNameFree(tx, dto.name);
      const created = await tx.demoMeetingLink.create({
        data: { name: dto.name, url: dto.url, platform: platformOf(dto.url, dto.platform), createdByUserId: userId },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'DemoMeetingLink',
        entityId: created.id,
        action: 'DEMO_MEETING_LINK_CREATED',
        actorUserId: userId,
        newValue: { name: created.name, url: created.url, platform: created.platform },
      });
      return created;
    });
  }

  async update(id: string, dto: UpdateDemoMeetingLinkDto, userId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const current = await tx.demoMeetingLink.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Meeting link not found');

      const name = dto.name ?? current.name;
      const url = dto.url ?? current.url;
      const isActive = dto.isActive ?? current.isActive;
      const platform = dto.url !== undefined || dto.platform !== undefined ? platformOf(url, dto.platform ?? current.platform) : current.platform;
      if (isActive && (name.toLowerCase() !== current.name.toLowerCase() || !current.isActive)) await this.assertNameFree(tx, name, id);

      const data: Record<string, unknown> = {};
      const before: Record<string, unknown> = {};
      for (const [key, value] of Object.entries({ name, url, platform, isActive })) {
        if (value !== (current as Record<string, unknown>)[key]) {
          data[key] = value;
          before[key] = (current as Record<string, unknown>)[key];
        }
      }
      if (Object.keys(data).length === 0) return current;
      if (!url) throw new BadRequestException('The meeting link cannot be empty.');

      const updated = await tx.demoMeetingLink.update({ where: { id }, data: { ...data, updatedByUserId: userId } });
      await this.audit.recordInTx(tx, {
        entityType: 'DemoMeetingLink',
        entityId: id,
        action: 'DEMO_MEETING_LINK_UPDATED',
        actorUserId: userId,
        oldValue: before,
        newValue: data,
      });
      return updated;
    });
  }

  private async assertNameFree(tx: PrismaTxClient, name: string, exceptId?: string) {
    const clash = await tx.demoMeetingLink.findFirst({
      where: { isActive: true, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`There is already a link called "${name}".`);
  }
}
