import { Controller, Get, Param, UseGuards } from '@nestjs/common';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { TutorStudentsService } from './tutor-students.service';

/** The signed-in tutor's own students. The id names a student, never a tutor, and only the tutor's own students are found. */
@UseGuards(RbacGuard)
@Controller('tutor-portal/students')
export class TutorStudentsController {
  constructor(private readonly students: TutorStudentsService) {}

  @Get()
  @RequirePermissions('tutor.portal.read')
  list(@CurrentUser() user: RequestUser) {
    return this.students.list(user.id);
  }

  @Get(':id')
  @RequirePermissions('tutor.portal.read')
  profile(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.students.profile(user.id, id);
  }
}
