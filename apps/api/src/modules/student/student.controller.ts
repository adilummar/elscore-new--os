import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RbacService } from '../../common/rbac/rbac.service';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';
import { FAMILY_EXCEPTION_PERMISSION } from '../mentoring/second-child';

import { CreateRequirementDto } from './dto/create-requirement.dto';
import { CreateStudentDto } from './dto/create-student.dto';
import { DeleteStudentDto } from './dto/delete-student.dto';
import { SkipDemoDto } from './dto/skip-demo.dto';
import { UpdateRequirementDto } from './dto/update-requirement.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { StudentService } from './student.service';

@UseGuards(RbacGuard)
@Controller()
export class StudentController {
  constructor(
    private readonly studentService: StudentService,
    private readonly rbacService: RbacService,
  ) {}

  private async hasReadAll(userId: string): Promise<boolean> {
    const perms = await this.rbacService.getPermissionsForUser(userId);
    return perms.has('lead.read-all');
  }

  @Post('students')
  @RequirePermissions('student.create')
  async create(@Body() dto: CreateStudentDto, @CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    return this.studentService.create(dto, user.id, readAll);
  }

  @Get('students/:id')
  @RequirePermissions('student.read')
  async findOne(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    return this.studentService.findOne(id, user.id, readAll);
  }

  @Patch('students/:id')
  @RequirePermissions('student.update')
  async update(@Param('id') id: string, @Body() dto: UpdateStudentDto, @CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    return this.studentService.update(id, dto, user.id, readAll);
  }

  @Post('students/:id/skip-demo')
  @RequirePermissions(FAMILY_EXCEPTION_PERMISSION)
  skipDemo(@Param('id') id: string, @Body() dto: SkipDemoDto, @CurrentUser() user: RequestUser) {
    return this.studentService.skipDemo(id, dto.reason, user.id);
  }

  /** Sales enrols one child before any payment: 3 hours of classes, then a pause until Finance verifies one. */
  @Post('students/:id/enrol-before-payment')
  @RequirePermissions('lead.status.change')
  async enrolBeforePayment(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.studentService.enrolBeforePayment(id, user.id, await this.hasReadAll(user.id));
  }

  @Delete('students/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('student.delete')
  async deleteStudent(
    @Param('id') id: string,
    @Body() dto: DeleteStudentDto,
    @CurrentUser() user: RequestUser,
  ) {
    const readAll = await this.hasReadAll(user.id);
    await this.studentService.deleteStudent(id, dto.reason, user.id, readAll);
  }

  @Post('students/:id/requirements')
  @RequirePermissions('requirement.create')
  async createRequirement(@Param('id') id: string, @Body() dto: CreateRequirementDto, @CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    return this.studentService.createRequirement(id, dto, user.id, readAll);
  }

  @Patch('requirements/:id')
  @RequirePermissions('requirement.update')
  async updateRequirement(@Param('id') id: string, @Body() dto: UpdateRequirementDto, @CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    return this.studentService.updateRequirement(id, dto, user.id, readAll);
  }

  @Delete('requirements/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('requirement.delete')
  async deleteRequirement(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    await this.studentService.deleteRequirement(id, user.id, readAll);
  }

  @Post('students/bundle')
  @RequirePermissions('student.create')
  async saveBundle(@Body() dto: any, @CurrentUser() user: RequestUser) {
    const readAll = await this.hasReadAll(user.id);
    const { leadId, studentId, ...data } = dto;
    return this.studentService.saveBundle(leadId, studentId || null, data, user.id, readAll);
  }
}
