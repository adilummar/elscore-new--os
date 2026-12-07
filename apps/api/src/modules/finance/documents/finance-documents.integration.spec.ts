/**
 * Proof file tests. Type detection and name cleaning run anywhere; storage needs a real PostgreSQL
 * database and is skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../common/prisma/prisma.service';

import { cleanFileName, detectProofType, FinanceDocumentsService } from './finance-documents.service';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const PDF = Buffer.from('%PDF-1.4\n%test\n');

describe('proof file checks', () => {
  it('trusts the bytes, not the name or the claimed type', () => {
    expect(detectProofType(PNG)?.mime).toBe('image/png');
    expect(detectProofType(PDF)?.mime).toBe('application/pdf');
    expect(detectProofType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg');
    expect(detectProofType(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
    expect(detectProofType(Buffer.from('MZ executable'))).toBeNull();
  });

  it('cleans file names so they cannot carry paths or break a header', () => {
    expect(cleanFileName('../../etc/passwd', 'pdf')).toBe('passwd.pdf');
    expect(cleanFileName('receipt "march".png', 'png')).toBe('receipt _march_.png');
    expect(cleanFileName('photo.JPEG', 'jpg')).toBe('photo.JPEG');
    expect(cleanFileName('', 'pdf')).toBe('proof.pdf');
  });
});

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Proof files (real database)', () => {
  let prisma: PrismaService;
  let docs: FinanceDocumentsService;
  const perms: Record<string, string[]> = {};
  const run = Date.now().toString(36) + 'd';
  let dir: string;
  let seller: string;
  let verifier: string;
  let other: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finance-docs-'));
    process.env.FINANCE_STORAGE_DIR = dir;
    prisma = new PrismaService();
    await prisma.$connect();
    const rbac = { getPermissionsForUser: (id: string) => Promise.resolve(new Set(perms[id] ?? [])) } as never;
    docs = new FinanceDocumentsService(prisma, rbac);
    const user = async (label: string, p: string[]) => {
      const u = await prisma.user.create({ data: { email: `${label}-${run}@it.test`, passwordHash: 'x' } });
      perms[u.id] = p;
      return u.id;
    };
    seller = await user('seller', ['finance.submission.create']);
    verifier = await user('verifier', ['finance.submission.verify']);
    other = await user('other', []);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.FINANCE_STORAGE_DIR;
  });

  it('stores an allowed file privately and lets the uploader and checkers open it, nobody else', async () => {
    const saved = await docs.upload({ originalname: 'transfer.png', mimetype: 'image/png', buffer: PNG }, seller);
    expect(saved.reference).toBe(`/finance/documents/${saved.id}`);
    expect(saved.mimeType).toBe('image/png');

    const row = await prisma.financeDocument.findUniqueOrThrow({ where: { id: saved.id } });
    expect(fs.readFileSync(path.join(dir, row.fileKey)).equals(PNG)).toBe(true);

    const mine = await docs.open(saved.id, seller);
    mine.stream.destroy();
    const checker = await docs.open(saved.id, verifier);
    checker.stream.destroy();
    await expect(docs.open(saved.id, other)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses people who attach no proof, empty files and files that are not PDF or images', async () => {
    await expect(docs.upload({ originalname: 'a.png', mimetype: 'image/png', buffer: PNG }, other)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(docs.upload(undefined, seller)).rejects.toThrow(/Choose a file/);
    await expect(docs.upload({ originalname: 'evil.png', mimetype: 'image/png', buffer: Buffer.from('<svg onload=alert(1)>') }, seller)).rejects.toBeInstanceOf(BadRequestException);
    await expect(docs.upload({ originalname: 'big.pdf', mimetype: 'application/pdf', buffer: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]) }, seller)).rejects.toThrow(/5 MB/);
  });

  it('keeps the record unchangeable in the database', async () => {
    const saved = await docs.upload({ originalname: 'invoice.pdf', mimetype: 'application/pdf', buffer: PDF }, seller);
    await expect(prisma.financeDocument.update({ where: { id: saved.id }, data: { fileName: 'x.pdf' } })).rejects.toThrow(/cannot be changed or deleted/);
    await expect(prisma.financeDocument.delete({ where: { id: saved.id } })).rejects.toThrow(/cannot be changed or deleted/);
  });
});
