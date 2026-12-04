import { Controller, Get, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';

import { FinanceDocumentsService, MAX_PROOF_BYTES, UploadedProof } from './finance-documents.service';

/**
 * Proof files. Upload and download have no single static permission: FinanceDocumentsService allows
 * upload to anyone who submits payments, records expenses or asks for refunds, and download to the
 * uploader and the people who check proof.
 */
@ApiTags('finance-documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/documents')
export class FinanceDocumentsController {
  constructor(private readonly documents: FinanceDocumentsService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PROOF_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a proof file (PDF, PNG, JPG or WebP, up to 5 MB)' })
  uploadDocument(@UploadedFile() file: UploadedProof | undefined, @CurrentUser() user: RequestUser) {
    return this.documents.upload(file, user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Open a proof file' })
  async downloadDocument(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser, @Res() res: Response) {
    const { doc, stream } = await this.documents.open(id, user.id);
    res.set({
      'Content-Type': doc.mimeType,
      'Content-Disposition': `inline; filename="${encodeURIComponent(doc.fileName)}"`,
      'Content-Length': String(doc.fileSize),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, no-store',
    });
    stream.pipe(res);
  }
}
