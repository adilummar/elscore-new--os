import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { QuotationController } from './quotation.controller';
import { QuotationService } from './quotation.service';
import { PdfService } from './pdf.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthorizationService } from '../../common/rbac/authorization.service';
import { JwtAuthGuard } from '../../common/auth/guards/jwt-auth.guard';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { Response } from 'express';

describe('QuotationController - PDF Download', () => {
  let controller: QuotationController;
  let mockPrisma: any;
  let mockPdfService: any;
  let mockAuthzService: any;
  let mockQuotationService: any;
  let mockRes: Partial<Response>;
  let perms: (granted: string[]) => void;

  beforeEach(async () => {
    mockQuotationService = {
      canSeeAllQuotations: jest.fn().mockResolvedValue(true),
      // Lead owner, lead.read-all or the assigned Mentor: the service decides; here it says yes unless a test says no.
      assertCanWorkOnStudent: jest.fn().mockResolvedValue(undefined),
    };
    mockPrisma = {
      quotation: {
        findUnique: jest.fn(),
      },
    };
    mockPdfService = {
      generateQuotationPdf: jest.fn(),
    };
    mockAuthzService = {
      hasPermissions: jest.fn(),
    };
    perms = (granted: string[]) =>
      mockAuthzService.hasPermissions.mockImplementation(async (_id: string, codes: string[]) => codes.every((c) => granted.includes(c)));
    mockRes = {
      setHeader: jest.fn(),
      end: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [QuotationController],
      providers: [
        { provide: QuotationService, useValue: mockQuotationService },
        { provide: PdfService, useValue: mockPdfService },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuthorizationService, useValue: mockAuthzService },
      ],
    }).compile();

    controller = module.get<QuotationController>(QuotationController);
  });

  it('does not re-apply JwtAuthGuard so God View identity is preserved', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, QuotationController) ?? [];
    expect(guards).not.toEqual(expect.arrayContaining([JwtAuthGuard]));
  });

  it('should authorize and download PDF for owner', async () => {
    mockPrisma.quotation.findUnique.mockResolvedValue({
      id: 'q1',
      quotationNumber: 'QT-1',
      lead: { assignedToUserId: 'user-1' },
      lineItems: [],
    });
    perms(['quotation.read']);
    mockPdfService.generateQuotationPdf.mockResolvedValue(Buffer.from('pdf content'));

    await controller.downloadPdf('q1', { id: 'user-1' }, mockRes as Response);

    expect(mockRes.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
    expect(mockRes.end).toHaveBeenCalled();
  });

  it('should authorize and download PDF for god-view (all) permission', async () => {
    mockPrisma.quotation.findUnique.mockResolvedValue({
      id: 'q1',
      quotationNumber: 'QT-1',
      lead: { assignedToUserId: 'user-2' }, // different owner
      lineItems: [],
    });
    mockAuthzService.hasPermissions.mockResolvedValue(true); // Has lead.read.all
    mockPdfService.generateQuotationPdf.mockResolvedValue(Buffer.from('pdf content'));

    await controller.downloadPdf('q1', { id: 'user-1' }, mockRes as Response);

    expect(mockRes.end).toHaveBeenCalled();
  });

  it.each([['PENDING', false], ['REJECTED', false], ['APPROVED', true], [null, true]])('Sales Head check %s: download allowed %s', async (headCheck, allowed) => {
    mockPrisma.quotation.findUnique.mockResolvedValue({ id: 'q1', quotationNumber: 'QT-1', headCheck, lead: { assignedToUserId: 'user-1' }, lineItems: [] });
    perms(['quotation.read']);
    mockPdfService.generateQuotationPdf.mockResolvedValue(Buffer.from('pdf'));
    const download = controller.downloadPdf('q1', { id: 'user-1' }, mockRes as Response);
    if (allowed) await expect(download).resolves.toBeUndefined();
    else await expect(download).rejects.toThrow('The Sales Head must verify this quotation');
    expect(mockPdfService.generateQuotationPdf).toHaveBeenCalledTimes(allowed ? 1 : 0);
  });

  it('should block unauthorized download (IDOR prevention)', async () => {
    mockPrisma.quotation.findUnique.mockResolvedValue({
      id: 'q1',
      quotationNumber: 'QT-1',
      lead: { assignedToUserId: 'user-2' }, // different owner
      lineItems: [],
    });
    perms(['quotation.read']); // No global read permission, not the owner or Mentor
    mockQuotationService.assertCanWorkOnStudent.mockRejectedValue(new ForbiddenException('no'));

    await expect(controller.downloadPdf('q1', { id: 'user-1' }, mockRes as Response))
      .rejects.toThrow(ForbiddenException);
  });

  it('outside Sales, a quotation not sent to Finance cannot be downloaded', async () => {
    mockPrisma.quotation.findUnique.mockResolvedValue({
      id: 'q1',
      quotationNumber: 'QT-1',
      sentToFinanceAt: null,
      lead: { assignedToUserId: 'user-2' },
      lineItems: [],
    });
    perms(['quotation.read', 'quotation.finance.read', 'lead.read-all']);
    mockQuotationService.canSeeAllQuotations.mockResolvedValue(false);

    await expect(controller.downloadPdf('q1', { id: 'finance-1' }, mockRes as Response)).rejects.toThrow(NotFoundException);
    expect(mockPdfService.generateQuotationPdf).not.toHaveBeenCalled();
  });

  it('outside Sales, a quotation sent to Finance can be downloaded', async () => {
    mockPrisma.quotation.findUnique.mockResolvedValue({
      id: 'q1',
      quotationNumber: 'QT-1',
      sentToFinanceAt: new Date(),
      lead: { assignedToUserId: 'user-2' },
      lineItems: [],
    });
    perms(['quotation.finance.read']);
    mockQuotationService.assertCanWorkOnStudent.mockRejectedValue(new ForbiddenException('not their student'));
    mockQuotationService.canSeeAllQuotations.mockResolvedValue(false);
    mockPdfService.generateQuotationPdf.mockResolvedValue(Buffer.from('pdf content'));

    await controller.downloadPdf('q1', { id: 'finance-1' }, mockRes as Response);
    expect(mockRes.end).toHaveBeenCalled();
  });

  it("Finance without quotation.read cannot open a quotation that was not sent", async () => {
    mockPrisma.quotation.findUnique.mockResolvedValue({ id: "q1", quotationNumber: "QT-1", sentToFinanceAt: null, lead: { assignedToUserId: "user-2" }, lineItems: [] });
    perms(["quotation.finance.read"]);
    await expect(controller.downloadPdf("q1", { id: "finance-1" }, mockRes as Response)).rejects.toThrow(ForbiddenException);
    expect(mockPdfService.generateQuotationPdf).not.toHaveBeenCalled();
  });
});
