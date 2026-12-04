import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';

export const MAX_PROOF_BYTES = 5 * 1024 * 1024;

/** People who attach proof: anyone who submits a payment, records an expense or asks for a refund. */
const CAN_UPLOAD = ['finance.submission.create', 'finance.expense.create', 'finance.expense.submit', 'finance.refund.request'];
/** People who check proof, besides the person who uploaded it. */
const CAN_READ = ['finance.submission.read', 'finance.submission.verify', 'finance.expense.read', 'finance.expense.verify', 'finance.bill.read.all', 'finance.refund.read'];

export interface UploadedProof {
  originalname: string;
  mimetype: string;
  size?: number;
  buffer: Buffer;
}

/** Works out the real type from the file's first bytes; the browser's claimed type is not trusted. */
export function detectProofType(buffer: Buffer): { mime: string; ext: string } | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

/** A name that is safe in a header and on screen: no paths, no control characters, at most 120 characters. */
export function cleanFileName(name: string, ext: string): string {
  const base = path.basename(name || '').replace(/[^\w .()-]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!base) return `proof.${ext}`;
  return base.toLowerCase().endsWith(`.${ext}`) || (ext === 'jpg' && /\.jpe?g$/i.test(base)) ? base : `${base}.${ext}`;
}

/**
 * Proof files for Finance (payment screenshots, supplier invoices). Files are written once to private
 * disk storage and never changed; the database row is immutable. Only the uploader and people whose
 * work is checking proof can download one.
 */
@Injectable()
export class FinanceDocumentsService {
  private readonly root = path.resolve(process.env.FINANCE_STORAGE_DIR || path.join(process.cwd(), 'storage', 'private', 'finance'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
  ) {}

  private async can(userId: string, codes: string[]) {
    const perms = await this.rbac.getPermissionsForUser(userId);
    return codes.some((c) => perms.has(c));
  }

  async upload(file: UploadedProof | undefined, userId: string) {
    if (!(await this.can(userId, CAN_UPLOAD))) throw new ForbiddenException('You cannot attach proof');
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file to upload');
    if (file.buffer.length > MAX_PROOF_BYTES) throw new BadRequestException('The file is larger than 5 MB');
    const type = detectProofType(file.buffer);
    if (!type) throw new BadRequestException('Upload a PDF, PNG, JPG or WebP file');

    const now = new Date();
    const fileKey = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${type.ext}`;
    const target = path.join(this.root, fileKey);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    // 'wx' never overwrites: a file, once written, stays as it was.
    await fs.promises.writeFile(target, file.buffer, { flag: 'wx' });

    try {
      const doc = await this.prisma.financeDocument.create({
        data: {
          fileKey,
          fileName: cleanFileName(file.originalname, type.ext),
          mimeType: type.mime,
          fileSize: file.buffer.length,
          sha256: createHash('sha256').update(file.buffer).digest('hex'),
          uploadedBy: userId,
        },
      });
      return { id: doc.id, fileName: doc.fileName, mimeType: doc.mimeType, fileSize: doc.fileSize, reference: `/finance/documents/${doc.id}` };
    } catch (err) {
      await fs.promises.unlink(target).catch(() => undefined);
      throw err;
    }
  }

  async open(id: string, userId: string) {
    const doc = await this.prisma.financeDocument.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException('File not found');
    if (doc.uploadedBy !== userId && !(await this.can(userId, CAN_READ))) throw new NotFoundException('File not found');
    const full = path.resolve(this.root, doc.fileKey);
    if (!full.startsWith(this.root + path.sep)) throw new NotFoundException('File not found');
    try {
      await fs.promises.access(full, fs.constants.R_OK);
    } catch {
      throw new NotFoundException('The file is missing from storage');
    }
    return { doc, stream: fs.createReadStream(full) };
  }
}
