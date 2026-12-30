import { Module } from '@nestjs/common';

import { AuditModule } from '../../common/audit/audit.module';
import { IdGeneratorModule } from '../../common/id-generator/id-generator.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { RbacModule } from '../../common/rbac/rbac.module';
import { DemoModule } from '../demo/demo.module';
import { MentoringModule } from '../mentoring/mentoring.module';
import { RoundRobinModule } from '../round-robin/round-robin.module';

import { LeadBulkController } from './lead-bulk.controller';
import { LeadBulkService } from './lead-bulk.service';
import { LeadController } from './lead.controller';
import { LeadService } from './lead.service';

@Module({
  imports: [PrismaModule, AuditModule, IdGeneratorModule, RbacModule, RoundRobinModule, MentoringModule, DemoModule],
  controllers: [LeadBulkController, LeadController],
  providers: [LeadService, LeadBulkService],
  exports: [LeadService],
})
export class LeadModule {}
