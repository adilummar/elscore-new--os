import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import {
  CancelTutorFollowUpDto,
  CompleteTutorFollowUpDto,
  CreateTutorFollowUpDto,
  ListTutorFollowUpsQueryDto,
  RescheduleTutorFollowUpDto,
} from './hiring-follow-up.dto';
import { HiringFollowUpService } from './hiring-follow-up.service';

/** Tutor HR follow-ups with candidates (like Sales follow-ups). */
@ApiTags('Tutor Hiring')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('tutor-hr/hiring')
export class HiringFollowUpController {
  constructor(private readonly service: HiringFollowUpService) {}

  @Get('follow-ups')
  @RequirePermissions('tutor_lead.read')
  @ApiOperation({ summary: 'Follow-ups by view (overdue, today, upcoming, done); your own, or everyone for the Tutor Head / HR Manager' })
  list(@Query() q: ListTutorFollowUpsQueryDto, @CurrentUser() user: RequestUser) {
    return this.service.list(q, user.id);
  }

  @Get('follow-ups/summary')
  @RequirePermissions('tutor_lead.read')
  summary(@Query() q: ListTutorFollowUpsQueryDto, @CurrentUser() user: RequestUser) {
    return this.service.summary(user.id, q.scope);
  }

  @Get('candidates/:id/follow-ups')
  @RequirePermissions('tutor_lead.read')
  forCandidate(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listForCandidate(id);
  }

  @Post('candidates/:id/follow-ups')
  @RequirePermissions('tutor_lead.update')
  @ApiOperation({ summary: 'Schedule a follow-up with a candidate' })
  schedule(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateTutorFollowUpDto, @CurrentUser() user: RequestUser) {
    return this.service.schedule(id, dto, user.id);
  }

  @Post('follow-ups/:id/complete')
  @RequirePermissions('tutor_lead.update')
  @ApiOperation({ summary: 'Complete a follow-up with what happened, optionally scheduling the next one' })
  complete(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CompleteTutorFollowUpDto, @CurrentUser() user: RequestUser) {
    return this.service.complete(id, dto, user.id);
  }

  @Post('follow-ups/:id/reschedule')
  @RequirePermissions('tutor_lead.update')
  @ApiOperation({ summary: 'Move a follow-up; the earlier time and the reason are kept' })
  reschedule(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RescheduleTutorFollowUpDto, @CurrentUser() user: RequestUser) {
    return this.service.reschedule(id, dto, user.id);
  }

  @Post('follow-ups/:id/cancel')
  @RequirePermissions('tutor_lead.update')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelTutorFollowUpDto, @CurrentUser() user: RequestUser) {
    return this.service.cancel(id, dto, user.id);
  }
}
