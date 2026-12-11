import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';

import { ValidatedUser } from '../../common/auth/auth.service';
import { CurrentUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RbacService } from '../../common/rbac/rbac.service';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import {
  CreateDemoMeetingLinkDto,
  DEMO_MEETING_LINK_MANAGE,
  DemoMeetingLinkService,
  UpdateDemoMeetingLinkDto,
} from './demo-meeting-link.service';

/** Saved meeting links: the Demo team reads the active ones; the Demo Head manages them. */
@Controller('demo-meeting-links')
@UseGuards(RbacGuard)
export class DemoMeetingLinkController {
  constructor(
    private readonly links: DemoMeetingLinkService,
    private readonly rbac: RbacService,
  ) {}

  @Get()
  @RequirePermissions('demo.read')
  async list(@Query('includeInactive') includeInactive: string | undefined, @CurrentUser() user: ValidatedUser) {
    // Switched-off links are shown only to the people who manage them.
    const wantsAll = includeInactive === 'true' || includeInactive === '1';
    const canManage = wantsAll && (await this.rbac.getPermissionsForUser(user.id)).has(DEMO_MEETING_LINK_MANAGE);
    return this.links.list(canManage);
  }

  @Post()
  @RequirePermissions(DEMO_MEETING_LINK_MANAGE)
  async create(@Body() dto: CreateDemoMeetingLinkDto, @CurrentUser() user: ValidatedUser) {
    return this.links.create(dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions(DEMO_MEETING_LINK_MANAGE)
  async update(@Param('id') id: string, @Body() dto: UpdateDemoMeetingLinkDto, @CurrentUser() user: ValidatedUser) {
    return this.links.update(id, dto, user.id);
  }
}
