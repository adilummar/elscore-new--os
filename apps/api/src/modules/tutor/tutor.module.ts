import { Module } from '@nestjs/common';

import { AuthModule } from '../../common/auth/auth.module';

import { TutorAvailabilityService } from './tutor-availability.service';
import { TutorCalendarService } from './tutor-calendar.service';
import { TutorExceptionService } from './tutor-exception.service';
import { TutorComplaintsController, TutorFeedbackController, TutorRecordController } from './tutor-feedback.controller';
import { TutorRecordService } from './tutor-record.service';
import { TutorFeedbackService } from './tutor-feedback.service';
import { TutorPortalController } from './tutor-portal.controller';
import { TutorPortalService } from './tutor-portal.service';
import { TutorProfileController } from './tutor-profile.controller';
import { TutorProfileService } from './tutor-profile.service';
import { TutorRateController } from './tutor-rate.controller';
import { TutorRateService } from './tutor-rate.service';

@Module({
  imports: [AuthModule],
  controllers: [
    TutorProfileController,
    TutorRateController,
    TutorFeedbackController,
    TutorRecordController,
    TutorComplaintsController,
    TutorPortalController,
  ],
  providers: [
    TutorProfileService,
    TutorAvailabilityService,
    TutorCalendarService,
    TutorExceptionService,
    TutorPortalService,
    TutorRateService,
    TutorFeedbackService,
    TutorRecordService,
  ],
  exports: [
    TutorProfileService,
    TutorAvailabilityService,
    TutorRateService,
    TutorFeedbackService,
  ],
})
export class TutorModule {}
