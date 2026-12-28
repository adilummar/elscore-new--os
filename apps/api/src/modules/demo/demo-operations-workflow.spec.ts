import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  DemoStatus,
  DemoBookingStatus,
  DemoSessionStatus,
  LeadStatus,
  TutorAssignmentStatus,
  DemoParticipantType,
  DemoAttendanceStatus,
  DemoExceptionStatus,
  DemoOperationalStage,
  ParentConfirmationChannel,
  UserStatus,
} from '@prisma/client';

import { DemoService } from './demo.service';
import { DemoMultiSessionService } from './demo-multisession.service';
import { ValidatedUser } from '../../common/auth/auth.service';

describe('Demo Operations Workflow Specification & Stage Lifecycle Tests', () => {
  let demoService: DemoService;
  let multiSessionService: DemoMultiSessionService;
  let mockPrisma: any;
  let mockAudit: any;
  let mockIdSeq: any;
  let mockRbac: any;
  let mockQueue: any;

  const coordinatorUser: ValidatedUser = {
    id: 'user-coord-1',
    email: 'coordinator@elscore.com',
    mustChangePassword: false,
  };

  const salesUser: ValidatedUser = {
    id: 'user-sales-1',
    email: 'sales@elscore.com',
    mustChangePassword: false,
  };

  const salesHeadUser: ValidatedUser = {
    id: 'user-sales-head-1',
    email: 'saleshead@elscore.com',
    mustChangePassword: false,
  };

  const ceoUser: ValidatedUser = {
    id: 'user-ceo-1',
    email: 'ceo@elscore.com',
    mustChangePassword: false,
  };

  const adminUser: ValidatedUser = {
    id: 'user-admin-1',
    email: 'admin@elscore.com',
    mustChangePassword: false,
  };

  const tutorUser: ValidatedUser = {
    id: 'user-tutor-1',
    email: 'tutor@elscore.com',
    mustChangePassword: false,
  };

  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const futureIso = futureDate.toISOString();

  beforeEach(() => {
    mockAudit = {
      record: jest.fn().mockResolvedValue(undefined),
      recordInTx: jest.fn().mockResolvedValue(undefined),
    };
    mockIdSeq = {
      nextId: jest.fn().mockResolvedValue('DMO-1001'),
      nextIdInTx: jest.fn().mockResolvedValue('DMO-1001'),
    };
    mockRbac = {
      hasPermissions: jest.fn().mockResolvedValue(true),
      getPermissionsForUser: jest.fn().mockResolvedValue(new Set(['demo.book', 'demo.coordinate', 'demo.manage_all', 'demo.assign_tutor'])),
    };
    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: 'job-1' }),
    };

    mockPrisma = {
      $transaction: jest.fn().mockImplementation((callback) => callback(mockPrisma)),
      $queryRaw: jest.fn().mockResolvedValue([]),
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
      },
      userRole: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      lead: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      leadStatusHistory: {
        create: jest.fn().mockResolvedValue({ id: 'lsh-1' }),
      },
      student: {
        findUnique: jest.fn(),
      },
      demo: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      demoBooking: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      demoSession: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      demoSessionTutorAssignment: {
        create: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      demoMeetingLinkHistory: {
        create: jest.fn().mockResolvedValue({ id: 'link-hist-1' }),
      },
      demoOperationalStageHistory: {
        create: jest.fn().mockResolvedValue({ id: 'stage-hist-1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      demoBookingRescheduleHistory: {
        create: jest.fn().mockResolvedValue({ id: 'resched-hist-1' }),
      },
      demoRescheduleHistory: {
        create: jest.fn().mockResolvedValue({ id: 'legacy-resched-1' }),
      },
      demoAttendance: {
        create: jest.fn(),
        findFirst: jest.fn(),
      },
      demoFeedback: {
        create: jest.fn(),
      },
      demoFeedbackRecord: {
        upsert: jest.fn(),
      },
      demoRoadmap: {
        upsert: jest.fn(),
      },
      demoAcademicPlan: {
        upsert: jest.fn(),
      },
      roundRobinCoordinatorState: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };

    multiSessionService = new DemoMultiSessionService(mockPrisma);
    demoService = new DemoService(
      mockPrisma,
      mockAudit,
      mockIdSeq,
      mockRbac,
      mockQueue,
      multiSessionService,
    );
  });

  describe('1. Stage Progression: VALID_DEMO on Initial Booking', () => {
    it('creates a demo booking in VALID_DEMO stage and logs initial stage history', async () => {
      mockPrisma.student.findUnique.mockResolvedValue({
        id: 'student-1',
        firstName: 'John',
        lastName: 'Doe',
        lead: {
          id: 'lead-1',
          status: LeadStatus.INTERESTED,
          assignedToUserId: salesUser.id,
        },
        requirements: [
          {
            id: 'req-1',
            subjectId: 'sub-1',
            gradeId: 'grade-1',
            curriculumId: 'curr-1',
          },
        ],
      });

      mockPrisma.demoBooking.create.mockImplementation((args: any) => ({
        ...args.data,
        id: args.data.id || 'booking-1',
      }));

      mockPrisma.demo.create.mockResolvedValue({
        id: 'demo-1',
        businessId: 'DMO-1001',
        status: DemoStatus.SCHEDULED,
      });

      mockPrisma.demoSession.create.mockResolvedValue({
        id: 'session-1',
        sessionOrder: 1,
        status: DemoSessionStatus.SCHEDULED,
      });

      mockPrisma.lead.update.mockResolvedValue({ id: 'lead-1', status: LeadStatus.DEMO_BOOKED });

      const result = await demoService.bookDemo(
        {
          studentId: 'student-1',
          requirementId: 'req-1',
          scheduledAt: futureIso,
          durationMinutes: 60,
        },
        salesUser,
      );

      expect(mockPrisma.demoBooking.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            operationalStage: DemoOperationalStage.VALID_DEMO,
            status: DemoBookingStatus.SCHEDULED,
          }),
        }),
      );

      expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'booking-1',
          previousStage: null,
          newStage: DemoOperationalStage.VALID_DEMO,
          changedByUserId: salesUser.id,
          reason: 'Initial demo booking',
        },
      });

      // Lead status transitions to DEMO_BOOKED
      expect(mockPrisma.lead.update).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: { status: LeadStatus.DEMO_BOOKED },
      });
    });
  });

  describe('2. Round-Robin Coordinator Allocation & Safeguards', () => {
    it('selects active eligible coordinator with lowest load and advances round-robin state', async () => {
      mockPrisma.roundRobinCoordinatorState.findMany.mockResolvedValue([
        {
          id: 'rrc-1',
          userId: 'user-coord-1',
          currentLoad: 2,
          lastReturnedAt: new Date('2026-10-19T08:00:00Z'),
          user: {
            status: UserStatus.ACTIVE,
            userRoles: [{ role: { code: 'DEMO_COORDINATOR' } }],
          },
        },
        {
          id: 'rrc-2',
          userId: 'user-coord-2',
          currentLoad: 5,
          lastReturnedAt: new Date('2026-10-19T09:00:00Z'),
          user: {
            status: UserStatus.ACTIVE,
            userRoles: [{ role: { code: 'DEMO_COORDINATOR' } }],
          },
        },
      ]);

      const coordinator = await multiSessionService.getRoundRobinNextCoordinator(mockPrisma);
      expect(coordinator).toBeDefined();
      expect(coordinator?.userId).toBe('user-coord-1');
    });

    it('NEVER selects a CEO as coordinator even if present in round-robin state', async () => {
      mockPrisma.roundRobinCoordinatorState.findMany.mockResolvedValue([
        {
          id: 'rrc-ceo',
          userId: 'user-ceo',
          currentLoad: 0,
          lastReturnedAt: new Date('2026-10-19T08:00:00Z'),
          user: {
            status: UserStatus.ACTIVE,
            userRoles: [{ role: { code: 'CEO' } }],
          },
        },
        {
          id: 'rrc-coord',
          userId: 'user-coord-1',
          currentLoad: 3,
          lastReturnedAt: new Date('2026-10-19T09:00:00Z'),
          user: {
            status: UserStatus.ACTIVE,
            userRoles: [{ role: { code: 'DEMO_COORDINATOR' } }],
          },
        },
      ]);

      const coordinator = await multiSessionService.getRoundRobinNextCoordinator(mockPrisma);
      expect(coordinator).toBeDefined();
      expect(coordinator?.userId).toBe('user-coord-1');
      expect(coordinator?.userId).not.toBe('user-ceo');
    });

    it('returns null and leaves booking unassigned when coordinator pool is empty', async () => {
      mockPrisma.roundRobinCoordinatorState.findMany.mockResolvedValue([]);

      const coordinator = await multiSessionService.getRoundRobinNextCoordinator(mockPrisma);
      expect(coordinator).toBeNull();
    });
  });

  describe('3. Preparation Gate: "How to take the class" Instructions', () => {
    it('blocks tutor assignment when preparation notes are empty or under 15 characters', async () => {
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.SCHEDULED,
        scheduledAt: futureDate,
        durationMinutes: 60,
        studentId: 'student-1',
      });

      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'booking-1',
        preparationNotes: null, // Empty preparation notes!
        coordinatorId: coordinatorUser.id,
      });

      await expect(
        demoService.assignTutor('demo-1', { tutorId: tutorUser.id }, coordinatorUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('saves preparation instructions, advances stage to PREPARATION, and logs stage history', async () => {
      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'booking-1',
        operationalStage: DemoOperationalStage.VALID_DEMO,
        status: DemoBookingStatus.SCHEDULED,
        coordinatorId: coordinatorUser.id,
      });

      mockPrisma.demoBooking.update.mockResolvedValue({
        id: 'booking-1',
        operationalStage: DemoOperationalStage.PREPARATION,
        preparationNotes: 'Please ensure camera and mic are working, open scratchpad on chapter 4',
      });

      const result = await demoService.savePreparation(
        'booking-1',
        {
          preparationNotes: 'Please ensure camera and mic are working, open scratchpad on chapter 4',
        },
        coordinatorUser,
      );

      expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
        where: { id: 'booking-1' },
        data: expect.objectContaining({
          preparationNotes: 'Please ensure camera and mic are working, open scratchpad on chapter 4',
          preparedByUserId: coordinatorUser.id,
          operationalStage: DemoOperationalStage.PREPARATION,
        }),
      });

      expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'booking-1',
          previousStage: DemoOperationalStage.VALID_DEMO,
          newStage: DemoOperationalStage.PREPARATION,
          changedByUserId: coordinatorUser.id,
          reason: 'Preparation instructions saved',
        },
      });
    });
  });

  describe('4. Multi-Session Tutor Assignment: TUTOR_ASSIGNED Stage', () => {
    it('advances stage to TUTOR_ASSIGNED only when all active sessions have an assigned tutor', async () => {
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.SCHEDULED,
        scheduledAt: futureDate,
        durationMinutes: 60,
        studentId: 'student-1',
      });

      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'booking-1',
        preparationNotes: 'Thorough preparation guidelines prepared for physics student',
        operationalStage: DemoOperationalStage.PREPARATION,
        coordinatorId: coordinatorUser.id,
      });

      mockPrisma.demoBooking.findUnique.mockResolvedValue({
        id: 'booking-1',
        operationalStage: DemoOperationalStage.PREPARATION,
      });

      mockPrisma.demo.update.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.ASSIGNED,
        tutorId: tutorUser.id,
      });

      mockPrisma.demoSession.findUnique.mockResolvedValue({
        id: 'session-1',
        status: DemoSessionStatus.SCHEDULED,
        tutorAssignments: [],
      });

      mockPrisma.demoSession.findMany.mockImplementation((args: any) => {
        if (args?.include?.tutorAssignments) {
          return [
            {
              id: 'session-1',
              tutorAssignments: [{ id: 'ta-1', status: TutorAssignmentStatus.ACTIVE }],
            },
          ];
        }
        return [{ id: 'session-1' }];
      });

      mockPrisma.demoSessionTutorAssignment.create.mockResolvedValue({
        id: 'ta-1',
        status: TutorAssignmentStatus.ACTIVE,
      });

      await demoService.assignTutor('demo-1', { tutorId: tutorUser.id }, coordinatorUser);

      expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
        where: { id: 'booking-1' },
        data: { operationalStage: DemoOperationalStage.TUTOR_ASSIGNED },
      });

      expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'booking-1',
          previousStage: DemoOperationalStage.PREPARATION,
          newStage: DemoOperationalStage.TUTOR_ASSIGNED,
          changedByUserId: coordinatorUser.id,
          reason: 'All active sessions assigned to tutors',
        },
      });
    });
  });

  describe('5. Link Sharing & History: LINK_SHARED Stage', () => {
    it('records meeting link, advances stage to LINK_SHARED, and writes versioned history', async () => {
      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'booking-1',
        operationalStage: DemoOperationalStage.TUTOR_ASSIGNED,
        status: DemoBookingStatus.SCHEDULED,
        coordinatorId: coordinatorUser.id,
      });

      mockPrisma.demoBooking.update.mockResolvedValue({
        id: 'booking-1',
        operationalStage: DemoOperationalStage.LINK_SHARED,
        meetingLink: 'https://meet.google.com/abc-defg-hij',
      });

      await demoService.recordMeetingLink(
        'booking-1',
        {
          meetingLink: 'https://meet.google.com/abc-defg-hij',
        },
        coordinatorUser,
      );

      expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
        where: { id: 'booking-1' },
        data: expect.objectContaining({
          meetingLink: 'https://meet.google.com/abc-defg-hij',
          meetingPlatform: 'GOOGLE_MEET',
          linkSharedByUserId: coordinatorUser.id,
          operationalStage: DemoOperationalStage.LINK_SHARED,
        }),
      });

      expect(mockPrisma.demoMeetingLinkHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'booking-1',
          sessionId: null,
          meetingLink: 'https://meet.google.com/abc-defg-hij',
          meetingPlatform: 'GOOGLE_MEET',
          sharedByUserId: coordinatorUser.id,
          reason: 'Meeting link provided',
        },
      });

      expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'booking-1',
          previousStage: DemoOperationalStage.TUTOR_ASSIGNED,
          newStage: DemoOperationalStage.LINK_SHARED,
          changedByUserId: coordinatorUser.id,
          reason: 'Meeting link recorded and shared internally',
        },
      });
    });
  });

  describe('6. Sales Handoff, WhatsApp Outreach & Dynamic Template Verification', () => {
    describe('Dynamic Template Generation (buildWhatsAppMessage)', () => {
      it('generates greeting with parent name when provided ("Hello Mrs. Sharma,")', () => {
        const msg = demoService.buildWhatsAppMessage({
          parentName: 'Mrs. Sharma',
          studentName: 'Aarav',
          sessions: [{ subjectName: 'Mathematics', tutorName: 'Priya Sharma' }],
          scheduledDate: '2026-10-21T11:00:00.000Z',
          meetingLink: 'https://meet.google.com/abc-xyz',
          coordinatorName: 'Aman Gupta',
        });
        expect(msg).toContain('Hello Mrs. Sharma,');
        expect(msg).not.toContain('Hello sir,');
        expect(msg).toContain('*Aarav*');
      });

      it('uses neutral fallback greeting ("Hello sir,") when parent name is null or blank', () => {
        const msgNull = demoService.buildWhatsAppMessage({
          parentName: null,
          studentName: 'Aarav',
          sessions: [{ subjectName: 'Mathematics', tutorName: 'Priya Sharma' }],
          scheduledDate: '2026-10-21T11:00:00.000Z',
          meetingLink: 'https://meet.google.com/abc-xyz',
          coordinatorName: 'Aman Gupta',
        });
        expect(msgNull).toContain('Hello sir,');
        expect(msgNull).not.toContain('Hello null,');

        const msgBlank = demoService.buildWhatsAppMessage({
          parentName: '   ',
          studentName: 'Aarav',
          sessions: [{ subjectName: 'Mathematics', tutorName: 'Priya Sharma' }],
          scheduledDate: '2026-10-21T11:00:00.000Z',
          meetingLink: 'https://meet.google.com/abc-xyz',
        });
        expect(msgBlank).toContain('Hello sir,');
      });

      it('formats single-session demo with subject and tutor', () => {
        const msg = demoService.buildWhatsAppMessage({
          parentName: 'Rajesh',
          studentName: 'Aarav',
          sessions: [{ subjectName: 'Mathematics', tutorName: 'Priya Sharma' }],
          scheduledDate: '2026-10-21T11:00:00.000Z',
          meetingLink: 'https://meet.google.com/abc-xyz',
        });
        expect(msg).toContain('📚 Subject: Mathematics');
        expect(msg).toContain('👩‍🏫 Tutor: Priya Sharma');
      });

      it('formats multi-session demo with different tutors ("Mathematics (Priya Sharma), Physics (Rahul Verma)")', () => {
        const msg = demoService.buildWhatsAppMessage({
          parentName: 'Rajesh',
          studentName: 'Aarav',
          sessions: [
            { subjectName: 'Mathematics', tutorName: 'Priya Sharma' },
            { subjectName: 'Physics', tutorName: 'Rahul Verma' },
          ],
          scheduledDate: '2026-10-21T11:00:00.000Z',
          meetingLink: 'https://meet.google.com/abc-xyz',
        });
        expect(msg).toContain('📚 Subject: Mathematics, Physics');
        expect(msg).toContain('👩‍🏫 Tutor: Priya Sharma (Mathematics), Rahul Verma (Physics)');
      });

      it('formats multi-session demo with same tutor without repeating name ("Mathematics, Physics" and single tutor)', () => {
        const msg = demoService.buildWhatsAppMessage({
          parentName: 'Rajesh',
          studentName: 'Aarav',
          sessions: [
            { subjectName: 'Mathematics', tutorName: 'Priya Sharma' },
            { subjectName: 'Physics', tutorName: 'Priya Sharma' },
          ],
          scheduledDate: '2026-10-21T11:00:00.000Z',
          meetingLink: 'https://meet.google.com/abc-xyz',
        });
        expect(msg).toContain('📚 Subject: Mathematics, Physics');
        expect(msg).toContain('👩‍🏫 Tutor: Priya Sharma');
      });

      it('formats the date and time in UAE time with the India time beside it', () => {
        // 2026-10-21T11:00:00.000Z is 3:00 PM UAE (+4:00) and 4:30 PM IST (+5:30) on Wed, 21 Oct 2026
        const msg = demoService.buildWhatsAppMessage({
          studentName: 'Aarav',
          sessions: [{ subjectName: 'Mathematics', tutorName: 'Priya Sharma' }],
          scheduledDate: new Date('2026-10-21T11:00:00.000Z'),
          meetingLink: 'https://meet.google.com/abc-xyz',
        });
        expect(msg).toContain('📅 Date: Wed, 21 Oct 2026');
        expect(msg).toContain('⏰ Time: 3:00 PM UAE (4:30 PM IST)');
      });

      it('names the India day when India is already past midnight', () => {
        // 2026-10-21T19:00:00.000Z is 11:00 PM UAE on Wed 21 Oct and 12:30 AM IST on Thu 22 Oct
        const msg = demoService.buildWhatsAppMessage({
          studentName: 'Aarav',
          sessions: [{ subjectName: 'Mathematics', tutorName: 'Priya Sharma' }],
          scheduledDate: '2026-10-21T19:00:00.000Z',
          meetingLink: 'https://meet.google.com/abc-xyz',
        });
        expect(msg).toContain('📅 Date: Wed, 21 Oct 2026');
        expect(msg).toContain('⏰ Time: 11:00 PM UAE (12:30 AM IST, Thu, 22 Oct)');
      });

      it('accurately includes meeting link and coordinator sign-off', () => {
        const msg = demoService.buildWhatsAppMessage({
          studentName: 'Aarav',
          sessions: [{ subjectName: 'Mathematics', tutorName: 'Priya Sharma' }],
          scheduledDate: '2026-10-21T11:00:00.000Z',
          meetingLink: 'https://meet.google.com/custom-session-link',
          coordinatorName: 'Aman Gupta',
        });
        expect(msg).toContain('🔗 Meet Link: https://meet.google.com/custom-session-link');
        expect(msg).toContain('Aman Gupta, Coordinator');
        expect(msg).toContain('Elscore Academy');
      });
    });

    describe('Phone Validation (validateAndFormatPhone)', () => {
      it('rejects numbers with fewer than 10 digits and sets waNumber to null', () => {
        const short = demoService.validateAndFormatPhone('98765');
        expect(short.isValidPhone).toBe(false);
        expect(short.waNumber).toBeNull();
        expect(short.phoneError).toContain('minimum 10 digits');

        const empty = demoService.validateAndFormatPhone(null);
        expect(empty.isValidPhone).toBe(false);
        expect(empty.waNumber).toBeNull();
      });

      it('formats 10-digit Indian phone numbers with "91" country prefix', () => {
        const phone = demoService.validateAndFormatPhone('9876543210');
        expect(phone.isValidPhone).toBe(true);
        expect(phone.waNumber).toBe('919876543210');
        expect(phone.cleanPhone).toBe('9876543210');
      });

      it('preserves numbers already having country code', () => {
        const phone = demoService.validateAndFormatPhone('+91 9876543210');
        expect(phone.isValidPhone).toBe(true);
        expect(phone.waNumber).toBe('919876543210');
      });
    });

    describe('WhatsApp Preview Endpoint (getWhatsAppPreview)', () => {
      beforeEach(() => {
        mockPrisma.demoBooking.findFirst.mockResolvedValue({
          id: 'booking-1',
          scheduledDate: new Date('2026-10-21T11:00:00.000Z'),
          meetingLink: 'https://meet.google.com/abc-defg-hij',
          operationalStage: DemoOperationalStage.LINK_SHARED,
          status: DemoBookingStatus.SCHEDULED,
          bookedByUserId: salesUser.id,
          student: { firstName: 'Alice', lastName: 'Smith' },
          lead: {
            id: 'lead-1',
            parentName: 'Mrs. Smith',
            primaryPhone: '9876543210',
            assignedToUserId: salesUser.id,
          },
          coordinator: {
            id: coordinatorUser.id,
            employee: { firstName: 'Aman', lastName: 'Gupta' },
          },
          sessions: [
            {
              sessionOrder: 1,
              subject: { name: 'Mathematics' },
              tutorAssignments: [
                {
                  status: TutorAssignmentStatus.ACTIVE,
                  tutor: { employee: { firstName: 'Priya', lastName: 'Sharma' } },
                },
              ],
            },
          ],
        });

        mockPrisma.userRole.findMany.mockImplementation((args: any) => {
          if (args?.where?.userId === salesUser.id) return [{ role: { code: 'SALES_COUNSELLOR' } }];
          if (args?.where?.userId === coordinatorUser.id) return [{ role: { code: 'DEMO_COORDINATOR' } }];
          return [];
        });

        mockRbac.getPermissionsForUser.mockImplementation((userId: string) => {
          if (userId === coordinatorUser.id) return Promise.resolve(new Set(['demo.coordinate']));
          if (userId === salesUser.id) return Promise.resolve(new Set(['demo.read_own']));
          return Promise.resolve(new Set());
        });
      });

      it('returns structured preview data and valid wa.me URL for owning Sales Counsellor', async () => {
        const preview = await demoService.getWhatsAppPreview('booking-1', salesUser);
        expect(preview.isValidPhone).toBe(true);
        expect(preview.parentName).toBe('Mrs. Smith');
        expect(preview.studentName).toBe('Alice Smith');
        expect(preview.coordinatorName).toBe('Aman Gupta');
        expect(preview.message).toContain('Hello Mrs. Smith,');
        expect(preview.message).toContain('📚 Subject: Mathematics');
        expect(preview.message).toContain('👩‍🏫 Tutor: Priya Sharma');
        expect(preview.waUrl).toContain('https://wa.me/919876543210?text=');
      });

      it('rejects a Demo Coordinator of another demo from previewing sales outreach', async () => {
        await expect(
          demoService.getWhatsAppPreview('booking-1', coordinatorUser),
        ).rejects.toThrow(ForbiddenException);
      });
    });

    describe('WhatsApp Outreach Recording & Authorization', () => {
      beforeEach(() => {
        mockPrisma.demoBooking.findFirst.mockResolvedValue({
          id: 'booking-1',
          scheduledDate: futureDate,
          meetingLink: 'https://meet.google.com/abc-defg-hij',
          preparationNotes: 'Laptop recommended',
          bookedByUserId: salesUser.id,
          operationalStage: DemoOperationalStage.LINK_SHARED,
          status: DemoBookingStatus.SCHEDULED,
          student: { firstName: 'Alice', lastName: 'Smith' },
          lead: {
            id: 'lead-1',
            parentName: 'Mrs. Smith',
            primaryPhone: '9876543210',
            assignedToUserId: salesUser.id,
          },
        });

        mockPrisma.userRole.findMany.mockImplementation((args: any) => {
          if (args?.where?.userId === salesUser.id) return [{ role: { code: 'SALES_COUNSELLOR' } }];
          if (args?.where?.userId === coordinatorUser.id) return [{ role: { code: 'DEMO_COORDINATOR' } }];
          return [];
        });
      });

      it('rejects a Demo Coordinator of another demo from initiating WhatsApp outreach', async () => {
        await expect(
          demoService.recordWhatsAppOutreach('booking-1', coordinatorUser),
        ).rejects.toThrow(ForbiddenException);
      });

      it('permits owning Sales Counsellor, updates whatsappOpenedAt, and audits outreach', async () => {
        const outreach = await demoService.recordWhatsAppOutreach('booking-1', salesUser);
        expect(outreach.success).toBe(true);
        expect(outreach.waUrl).toContain('https://wa.me/919876543210');
        expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
          where: { id: 'booking-1' },
          data: expect.objectContaining({
            whatsappOpenedByUserId: salesUser.id,
          }),
        });
      });

      it('proves opening WhatsApp does NOT record parent confirmation and does NOT advance stage', async () => {
        const outreach = await demoService.recordWhatsAppOutreach('booking-1', salesUser);
        expect(outreach.success).toBe(true);
        expect(mockPrisma.demoBooking.update).not.toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              parentConfirmedAt: expect.anything(),
            }),
          }),
        );
        expect(mockPrisma.demoBooking.update).not.toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              operationalStage: DemoOperationalStage.PARENT_CONFIRMATION,
            }),
          }),
        );
      });
    });

    describe('Parent Confirmation Authorization & Transitions', () => {
      beforeEach(() => {
        mockPrisma.demoBooking.findFirst.mockResolvedValue({
          id: 'booking-1',
          meetingLink: 'https://meet.google.com/abc-defg-hij',
          operationalStage: DemoOperationalStage.LINK_SHARED,
          status: DemoBookingStatus.SCHEDULED,
          bookedByUserId: salesUser.id,
          lead: { assignedToUserId: salesUser.id },
        });

        mockPrisma.demoBooking.update.mockResolvedValue({
          id: 'booking-1',
          operationalStage: DemoOperationalStage.PARENT_CONFIRMATION,
        });

        mockPrisma.userRole.findMany.mockImplementation((args: any) => {
          if (args?.where?.userId === salesUser.id) return [{ role: { code: 'SALES_COUNSELLOR' } }];
          if (args?.where?.userId === coordinatorUser.id) return [{ role: { code: 'DEMO_COORDINATOR' } }];
          if (args?.where?.userId === salesHeadUser.id) return [{ role: { code: 'SALES_HEAD' } }];
          if (args?.where?.userId === ceoUser.id) return [{ role: { code: 'CEO' } }];
          return [];
        });

        mockRbac.getPermissionsForUser.mockImplementation((userId: string) => {
          if (userId === coordinatorUser.id) return Promise.resolve(new Set(['demo.coordinate']));
          if (userId === salesUser.id) return Promise.resolve(new Set(['demo.read_own']));
          if (userId === salesHeadUser.id) return Promise.resolve(new Set(['demo.manage_team']));
          if (userId === ceoUser.id) return Promise.resolve(new Set(['demo.manage_all', 'analytics.ceo.read']));
          return Promise.resolve(new Set());
        });
      });

      it('rejects a Demo Coordinator of another demo from confirming parent meeting', async () => {
        await expect(
          demoService.confirmParentMeeting(
            'booking-1',
            { confirmationChannel: ParentConfirmationChannel.WHATSAPP_CHAT },
            coordinatorUser,
          ),
        ).rejects.toThrow(ForbiddenException);
      });

      it('permits owning Sales Counsellor, advances stage to PARENT_CONFIRMATION, and records history', async () => {
        await demoService.confirmParentMeeting(
          'booking-1',
          {
            confirmationChannel: ParentConfirmationChannel.WHATSAPP_CHAT,
            confirmationNotes: 'Mother confirmed via WhatsApp chat at 11:30 AM',
          },
          salesUser,
        );

        expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
          where: { id: 'booking-1' },
          data: expect.objectContaining({
            confirmationChannel: ParentConfirmationChannel.WHATSAPP_CHAT,
            confirmationNotes: 'Mother confirmed via WhatsApp chat at 11:30 AM',
            parentConfirmedByUserId: salesUser.id,
            operationalStage: DemoOperationalStage.PARENT_CONFIRMATION,
          }),
        });

        expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
          data: {
            bookingId: 'booking-1',
            previousStage: DemoOperationalStage.LINK_SHARED,
            newStage: DemoOperationalStage.PARENT_CONFIRMATION,
            changedByUserId: salesUser.id,
            reason: 'Parent confirmed via WHATSAPP_CHAT',
          },
        });
      });

      it('refuses the Sales Head, who only views demos (owner decision 2026-12-28)', async () => {
        await expect(
          demoService.confirmParentMeeting(
            'booking-1',
            { confirmationChannel: ParentConfirmationChannel.PHONE_CALL },
            salesHeadUser,
          ),
        ).rejects.toThrow(ForbiddenException);
      });

      it('permits CEO to confirm parent meeting even if not assigned to lead', async () => {
        await demoService.confirmParentMeeting(
          'booking-1',
          { confirmationChannel: ParentConfirmationChannel.EMAIL },
          ceoUser,
        );

        expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
          where: { id: 'booking-1' },
          data: expect.objectContaining({
            confirmationChannel: ParentConfirmationChannel.EMAIL,
            parentConfirmedByUserId: ceoUser.id,
            operationalStage: DemoOperationalStage.PARENT_CONFIRMATION,
          }),
        });
      });
    });
  });

  describe('7. Authoritative Demo Completion Gate: COMPLETED Stage', () => {
    it('enforces all 6 gates, transitions stage to COMPLETED, and protects leads in NEGOTIATION', async () => {
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.ASSIGNED,
        tutorId: tutorUser.id,
        student: {
          firstName: 'Alice',
          lead: {
            id: 'lead-1',
            status: LeadStatus.NEGOTIATION, // Protected status!
          },
        },
      });

      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'demo-1',
        operationalStage: DemoOperationalStage.PARENT_CONFIRMATION,
        coordinatorId: coordinatorUser.id,
      });

      mockPrisma.demoBooking.findUnique.mockResolvedValue({
        id: 'demo-1',
        operationalStage: DemoOperationalStage.PARENT_CONFIRMATION,
        attendances: [
          { participantType: DemoParticipantType.PARENT, status: DemoAttendanceStatus.PRESENT },
          { participantType: DemoParticipantType.COORDINATOR, status: DemoAttendanceStatus.PRESENT },
        ],
        sessions: [
          {
            id: 'session-1',
            sessionOrder: 1,
            status: DemoSessionStatus.COMPLETED,
            attendances: [
              { participantType: DemoParticipantType.TUTOR, status: DemoAttendanceStatus.PRESENT },
            ],
            exceptions: [],
          },
        ],
        feedbackRecord: { id: 'fb-1', rating: 5 },
        roadmap: { id: 'rm-1', recommendationPlan: '4 weeks' },
        academicPlan: { id: 'ap-1', learningGoal: 'Core mastery' },
      });

      mockPrisma.demo.update.mockResolvedValue({ id: 'demo-1', status: DemoStatus.COMPLETED });

      await demoService.completeDemo(
        'demo-1',
        {
          rating: 5,
          comments: 'Outstanding demo',
        },
        coordinatorUser,
      );

      // DemoBooking transitions to COMPLETED
      expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
        where: { id: 'demo-1' },
        data: {
          status: DemoBookingStatus.COMPLETED,
          operationalStage: DemoOperationalStage.COMPLETED,
        },
      });

      expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'demo-1',
          previousStage: DemoOperationalStage.PARENT_CONFIRMATION,
          newStage: DemoOperationalStage.COMPLETED,
          changedByUserId: coordinatorUser.id,
          reason: 'Authoritative completion gate satisfied',
        },
      });

      // Lead status is NOT regressed because it was in NEGOTIATION
      expect(mockPrisma.lead.update).not.toHaveBeenCalled();
    });
  });

  describe('8. Reschedule & No-Show Lifecycle', () => {
    it('marks demo as NOT_SHOW, updating status and stage', async () => {
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.ASSIGNED,
        tutorId: tutorUser.id,
        bookedByUserId: salesUser.id,
      });

      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'demo-1',
        operationalStage: DemoOperationalStage.PARENT_CONFIRMATION,
        coordinatorId: coordinatorUser.id,
      });

      await demoService.markNoShow('demo-1', { reason: 'Student did not join meet link' }, coordinatorUser);

      expect(mockPrisma.demoBooking.updateMany).toHaveBeenCalledWith({
        where: { id: 'demo-1' },
        data: {
          status: DemoBookingStatus.NO_SHOW,
          operationalStage: DemoOperationalStage.NOT_SHOW,
        },
      });

      expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'demo-1',
          previousStage: DemoOperationalStage.PARENT_CONFIRMATION,
          newStage: DemoOperationalStage.NOT_SHOW,
          changedByUserId: coordinatorUser.id,
          reason: 'Student did not join meet link',
        },
      });
    });

    it('reschedules a NOT_SHOW demo, resetting parent confirmation and setting isRescheduled = true', async () => {
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.NO_SHOW, // Recovering from NO_SHOW!
        tutorId: tutorUser.id,
        scheduledAt: new Date(),
        studentId: 'student-1',
        bookedByUserId: salesUser.id,
      });

      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'demo-1',
        operationalStage: DemoOperationalStage.NOT_SHOW,
        coordinatorId: coordinatorUser.id,
      });

      const newDate = new Date(Date.now() + 48 * 60 * 60 * 1000);

      await demoService.rescheduleDemo(
        'demo-1',
        {
          scheduledAt: newDate.toISOString(),
          durationMinutes: 45,
          reason: 'Parent requested to reschedule after missing session',
        },
        salesUser,
      );

      expect(mockPrisma.demoBooking.updateMany).toHaveBeenCalledWith({
        where: { id: 'demo-1' },
        data: expect.objectContaining({
          scheduledDate: newDate,
          totalDurationMin: 45,
          isRescheduled: true,
          operationalStage: DemoOperationalStage.RESCHEDULED,
          linkSharedAt: null,
          linkSharedByUserId: null,
          parentConfirmedAt: null,
          parentConfirmedByUserId: null,
          confirmationNotes: null,
          confirmationChannel: null,
          // The demo keeps its tutor, so the booking stays Assigned (2026-12-17).
          status: DemoBookingStatus.ASSIGNED,
        }),
      });

      expect(mockPrisma.demoOperationalStageHistory.create).toHaveBeenCalledWith({
        data: {
          bookingId: 'demo-1',
          previousStage: DemoOperationalStage.NOT_SHOW,
          newStage: DemoOperationalStage.RESCHEDULED,
          changedByUserId: salesUser.id,
          reason: 'Parent requested to reschedule after missing session',
        },
      });
    });

    it('marks a single session as NOT_SHOW without altering sibling active sessions or booking stage', async () => {
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.ASSIGNED,
        tutorId: tutorUser.id,
        bookedByUserId: salesUser.id,
      });

      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'demo-1',
        operationalStage: DemoOperationalStage.TUTOR_ASSIGNED,
        coordinatorId: coordinatorUser.id,
      });

      // Two sessions: session-1 (marked no-show) and session-2 (sibling still scheduled)
      mockPrisma.demoSession.findMany.mockResolvedValue([
        { id: 'session-1', status: DemoSessionStatus.NO_SHOW },
        { id: 'session-2', status: DemoSessionStatus.ASSIGNED },
      ]);

      await demoService.markNoShow(
        'demo-1',
        { sessionId: 'session-1', reason: 'Student skipped math session' },
        coordinatorUser,
      );

      // Session 1 updated to NO_SHOW specifically
      expect(mockPrisma.demoSession.updateMany).toHaveBeenCalledWith({
        where: {
          bookingId: 'demo-1',
          id: 'session-1',
        },
        data: { status: DemoSessionStatus.NO_SHOW },
      });

      // Sibling session-2 was NOT updated to NO_SHOW or CANCELLED
      expect(mockPrisma.demoSession.updateMany).not.toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'session-2' }),
        }),
      );

      // Booking level status should NOT be transitioned to NO_SHOW because session-2 is still active
      expect(mockPrisma.demo.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: DemoStatus.NO_SHOW },
        }),
      );
    });

    it('advances RESCHEDULED demo to LINK_SHARED when new meeting link is recorded', async () => {
      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'demo-1',
        operationalStage: DemoOperationalStage.RESCHEDULED,
        coordinatorId: coordinatorUser.id,
        status: DemoBookingStatus.SCHEDULED,
      });

      await demoService.recordMeetingLink(
        'demo-1',
        {
          meetingLink: 'https://meet.google.com/new-link-slot',
          meetingPlatform: 'GOOGLE_MEET',
          changeReason: 'Updated link for rescheduled session',
        },
        coordinatorUser,
      );

      expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'demo-1' },
          data: expect.objectContaining({
            meetingLink: 'https://meet.google.com/new-link-slot',
            operationalStage: DemoOperationalStage.LINK_SHARED,
          }),
        }),
      );
    });
  });

  describe('9. Coordinator Reassignment & Load Balancing', () => {
    it('reassigns coordinator and balances currentLoad on round-robin states', async () => {
      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'booking-1',
        coordinatorId: 'user-coord-1',
      });

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-coord-2',
        status: UserStatus.ACTIVE,
        employee: { firstName: 'Sarah', lastName: 'Connor' },
      });

      mockPrisma.roundRobinCoordinatorState.findUnique
        .mockResolvedValueOnce({ id: 'rrc-1', userId: 'user-coord-1', currentLoad: 4 })
        .mockResolvedValueOnce({ id: 'rrc-2', userId: 'user-coord-2', currentLoad: 1 });

      await demoService.reassignCoordinator(
        'booking-1',
        {
          coordinatorId: 'user-coord-2',
          reason: 'Rebalancing due to leave',
        },
        adminUser,
      );

      expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
        where: { id: 'booking-1' },
        data: { coordinatorId: 'user-coord-2' },
      });

      // Old coordinator load decremented
      expect(mockPrisma.roundRobinCoordinatorState.update).toHaveBeenCalledWith({
        where: { userId: 'user-coord-1' },
        data: { currentLoad: 3 },
      });

      // New coordinator load incremented
      expect(mockPrisma.roundRobinCoordinatorState.update).toHaveBeenCalledWith({
        where: { userId: 'user-coord-2' },
        data: { currentLoad: 2 },
      });
    });
  });

  describe('10. RBAC and Ownership Enforcement Negative Scenarios', () => {
    it('rejects cross-counsellor parent confirmation attempt', async () => {
      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'booking-1',
        meetingLink: 'https://meet.google.com/abc-xyz',
        status: DemoBookingStatus.SCHEDULED,
        lead: { assignedToUserId: 'other-sales-user' },
        bookedByUserId: 'other-sales-user',
      });

      mockRbac.getPermissionsForUser.mockResolvedValue(new Set(['demo.read_own']));
      mockRbac.hasPermissions.mockResolvedValue(false);
      mockPrisma.userRole.findMany.mockResolvedValue([
        { role: { code: 'SALES_COUNSELLOR' } },
      ]);

      const unassignedSalesUser: ValidatedUser = {
        id: 'unauthorized-sales-id',
        email: 'attacker@elscore.com',
        mustChangePassword: false,
      };

      await expect(
        demoService.confirmParentMeeting(
          'booking-1',
          { confirmationChannel: 'WHATSAPP_CHAT' },
          unassignedSalesUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects cross-coordinator tutor assignment attempt', async () => {
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'demo-1',
        status: DemoStatus.SCHEDULED,
      });

      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'demo-1',
        coordinatorId: 'coordinator-alice',
        preparationNotes: 'Instructions with plenty of characters to pass the preparation gate.',
      });

      mockRbac.getPermissionsForUser.mockResolvedValue(new Set(['demo.coordinate', 'demo.assign_tutor']));
      mockRbac.hasPermissions.mockResolvedValue(false);
      mockPrisma.userRole.findMany.mockResolvedValue([
        { role: { code: 'DEMO_COORDINATOR' } },
      ]);

      const foreignCoordinator: ValidatedUser = {
        id: 'coordinator-bob',
        email: 'bob@elscore.com',
        mustChangePassword: false,
      };

      await expect(
        demoService.assignTutor(
          'demo-1',
          { tutorId: tutorUser.id },
          foreignCoordinator,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects cross-counsellor WhatsApp preview and outreach attempt', async () => {
      mockPrisma.demoBooking.findFirst.mockResolvedValue({
        id: 'booking-1',
        meetingLink: 'https://meet.google.com/abc-xyz',
        operationalStage: DemoOperationalStage.LINK_SHARED,
        status: DemoBookingStatus.SCHEDULED,
        lead: { assignedToUserId: 'sales-owner-id', primaryPhone: '9876543210' },
        bookedByUserId: 'sales-owner-id',
      });

      mockRbac.getPermissionsForUser.mockResolvedValue(new Set(['demo.read_own']));
      mockRbac.hasPermissions.mockResolvedValue(false);
      mockPrisma.userRole.findMany.mockResolvedValue([
        { role: { code: 'SALES_COUNSELLOR' } },
      ]);

      const intruderSalesUser: ValidatedUser = {
        id: 'intruder-sales-id',
        email: 'intruder@elscore.com',
        mustChangePassword: false,
      };

      await expect(
        demoService.getWhatsAppPreview('booking-1', intruderSalesUser),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        demoService.recordWhatsAppOutreach('booking-1', intruderSalesUser),
      ).rejects.toThrow(ForbiddenException);
    });

    describe('Demo team shares with and confirms the parent (owner decision 2026-12-28)', () => {
      const act = async (roles: string[], coordinatorId: string | null, userId: string) => {
        mockPrisma.demoBooking.findFirst.mockResolvedValue({
          id: 'booking-1',
          coordinatorId,
          scheduledDate: futureDate,
          meetingLink: 'https://meet.google.com/abc-xyz',
          operationalStage: DemoOperationalStage.LINK_SHARED,
          status: DemoBookingStatus.SCHEDULED,
          student: { firstName: 'Alice', lastName: 'Smith' },
          lead: { id: 'lead-1', assignedToUserId: 'sales-owner-id', primaryPhone: '9876543210' },
        });
        mockRbac.getPermissionsForUser.mockResolvedValue(new Set(['demo.manage_team']));
        mockPrisma.userRole.findMany.mockResolvedValue(roles.map((code) => ({ role: { code } })));
        const user: ValidatedUser = { id: userId, email: 'demo@elscore.com', mustChangePassword: false };
        await demoService.getWhatsAppPreview('booking-1', user);
        await demoService.recordWhatsAppOutreach('booking-1', user);
        await demoService.confirmParentMeeting('booking-1', { confirmationChannel: 'WHATSAPP_CHAT' }, user);
      };

      it.each([
        ['Demo Head', ['DEMO_HEAD'], null],
        ['Demo Admin', ['DEMO_ADMIN'], null],
        ["the demo's coordinator", ['DEMO_COORDINATOR'], 'demo-user'],
      ])('allows %s and records them as the person who confirmed', async (_name, roles, coordinatorId) => {
        await act(roles, coordinatorId, 'demo-user');
        expect(mockPrisma.demoBooking.update).toHaveBeenCalledWith({
          where: { id: 'booking-1' },
          data: expect.objectContaining({ parentConfirmedByUserId: 'demo-user', operationalStage: DemoOperationalStage.PARENT_CONFIRMATION }),
        });
      });

      it('still refuses the Sales Head', async () => {
        await expect(act(['SALES_HEAD'], 'demo-user', 'demo-user')).rejects.toThrow('Sales Head can view demos but not change them.');
      });
    });
  });

  describe('11. Legacy Demo Record Handoff Accessibility', () => {
    it('allows owning Sales Counsellor to preview WhatsApp and confirm parent on legacy Demo records', async () => {
      // No DemoBooking record exists; legacy Demo record only
      mockPrisma.demoBooking.findFirst.mockResolvedValue(null);
      mockPrisma.demo.findUnique.mockResolvedValue({
        id: 'legacy-demo-1',
        meetingLink: 'https://meet.google.com/legacy-link',
        status: DemoStatus.SCHEDULED,
        scheduledAt: new Date('2026-10-22T10:00:00Z'),
        student: {
          firstName: 'Rohan',
          lastName: 'Mehta',
          lead: {
            assignedToUserId: salesUser.id,
            parentName: 'Sanjay Mehta',
            whatsappNumber: '9876543210',
          },
        },
        subject: { name: 'Mathematics' },
        tutor: {
          employee: { firstName: 'Kavita', lastName: 'Nair' },
        },
      });

      mockPrisma.demo.update.mockResolvedValue({
        id: 'legacy-demo-1',
        status: DemoStatus.SCHEDULED,
      });

      mockRbac.getPermissionsForUser.mockResolvedValue(new Set(['demo.read_own']));
      mockRbac.hasPermissions.mockResolvedValue(false);
      mockPrisma.userRole.findMany.mockResolvedValue([
        { role: { code: 'SALES_COUNSELLOR' } },
      ]);

      const preview = await demoService.getWhatsAppPreview('legacy-demo-1', salesUser);
      expect(preview.success).toBe(true);
      expect(preview.message).toContain('Hello Sanjay Mehta,');
      expect(preview.message).toContain('Mathematics');
      expect(preview.message).toContain('Kavita Nair');

      const confirmation = await demoService.confirmParentMeeting(
        'legacy-demo-1',
        { confirmationChannel: 'WHATSAPP_CHAT', confirmationNotes: 'Confirmed with Sanjay' },
        salesUser,
      );
      expect(confirmation.id).toBe('legacy-demo-1');
    });
  });
});
