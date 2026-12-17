import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { CreateTutorFeedbackDto } from './dto/tutor-feedback.dto';
import { TutorFeedbackService } from './tutor-feedback.service';
import { TutorRecordService } from './tutor-record.service';

/** Everything recorded about a tutor in one place. Internal: tutors never hold tutor.record.read. */
@ApiTags('Tutor Record')
@ApiBearerAuth()
@UseGuards(RbacGuard)
@Controller('tutors/profile/:profileId/record')
export class TutorRecordController {
  constructor(private readonly tutorRecord: TutorRecordService) {}

  @Get()
  @RequirePermissions('tutor.record.read')
  @ApiOperation({ summary: 'Demo reviews, observations, Mentor feedback, review notes and complaints for one tutor' })
  async getRecord(@Param('profileId') profileId: string, @CurrentUser() user: RequestUser) {
    return this.tutorRecord.getRecord(profileId, user.id);
  }
}

/** Only the complaints about a tutor, for demo staff, Mentors and HR when they check that tutor. Tutors never hold tutor.feedback.read. */
@ApiTags('Tutor Record')
@ApiBearerAuth()
@UseGuards(RbacGuard)
@Controller('tutors/profile/:tutorId/complaints')
export class TutorComplaintsController {
  constructor(private readonly tutorRecord: TutorRecordService) {}

  @Get()
  @RequirePermissions('tutor.feedback.read')
  @ApiOperation({ summary: 'Complaints about one tutor, by tutor profile id or user id' })
  async getComplaints(@Param('tutorId') tutorId: string, @CurrentUser() user: RequestUser) {
    return this.tutorRecord.getComplaints(tutorId, user.id);
  }
}

@ApiTags('Tutor Feedback')
@ApiBearerAuth()
@UseGuards(RbacGuard)
@Controller('tutors/profile/:profileId/feedback')
export class TutorFeedbackController {
  constructor(private readonly tutorFeedbackService: TutorFeedbackService) {}

  @Get()
  @RequirePermissions('tutor.feedback.read')
  @ApiOperation({ summary: 'Read internal tutor feedback' })
  async getFeedback(@Param('profileId') profileId: string) {
    return this.tutorFeedbackService.getFeedback(profileId);
  }

  @Post()
  @RequirePermissions('tutor.feedback.create')
  @ApiOperation({ summary: 'Submit tutor feedback' })
  async addFeedback(
    @Param('profileId') profileId: string,
    @Body() dto: CreateTutorFeedbackDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.tutorFeedbackService.addFeedback(profileId, dto, user.id);
  }
}
