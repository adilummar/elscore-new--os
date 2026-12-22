/**
 * Prisma Seed — EL SCORE OS
 *
 * Seeds all essential reference data required before any business module can operate.
 *
 * Sections (in order):
 *   1. Departments          — upsert name by code
 *   2. Roles                — insert a missing role; do not rewrite an existing row
 *   3. Permissions          — insert a missing permission; do not rewrite an existing row.
 *                             isProtected on two permission entries is not a database column
 *   4. Role–Permission      — on an empty user table, insert missing links.
 *                             On a populated user table, leave links unchanged unless
 *                             SEED_RECONCILE_ROLE_PERMISSIONS=true. Never delete links.
 *   5. ID Sequences         — insert missing rows at nextNumber 1; existing
 *                             nextNumber, prefix, and padding are left unchanged
 *   6. Reference data       — upsert subject, grade, and curriculum names
 *   7. Initial CEO admin    — only when the user table is empty
 *   8. System actor         — create system@elscore.internal with no roles when
 *                             that email is absent; never change an existing row
 *
 * Does not create HR logins. Does not create a CEO login when any user exists.
 * The system actor is an audit FK (id SYSTEM). Login, password reset, password
 * change, and role assignment reject that identity. This script does not delete
 * a role already stored on an existing system row.
 * Run with: pnpm db:seed
 * Optional: SEED_RECONCILE_ROLE_PERMISSIONS=true inserts missing role-permission
 * links on a populated database and still does not delete links.
 */

import { PrismaClient, UserStatus, EmploymentStatus, DepartmentStatus } from '@prisma/client';
import * as argon2 from 'argon2';

import {
  SEQUENCE_DEFINITIONS,
  sequenceUpsertArgs,
} from '../src/common/id-generator/sequence-definitions';
import {
  SYSTEM_ACTOR_EMAIL,
  shouldCreateInitialCeoAdmin,
  systemActorCreateData,
} from '../src/common/id-generator/seed-identity';
import {
  planRolePermissionSeed,
  preservedCatalogUpdate,
  reconcileRolePermissionsRequested,
} from '../src/common/id-generator/seed-permission-plan';

const prisma = new PrismaClient();

// =============================================================================
// DEPARTMENTS
// =============================================================================

const DEPARTMENTS = [
  { code: 'ADMIN', name: 'Administration' },
  { code: 'MARKETING', name: 'Marketing' },
  { code: 'SALES', name: 'Sales' },
  { code: 'ACADEMICS', name: 'Academics' },
  { code: 'FINANCE', name: 'Finance' },
  { code: 'HR', name: 'Human Resources' },
  { code: 'MENTORING', name: 'Mentoring' },
];

// =============================================================================
// ROLES
//
// isSystem:    true for all seeded roles — cannot be deleted via API.
// isProtected: true for CEO and CO_FOUNDER only — HR Manager cannot assign these.
// isCustom:    false for all seeded roles — custom roles are created at runtime.
// =============================================================================

const ROLES: Array<{
  code: string;
  name: string;
  description?: string;
  isSystem: boolean;
  isProtected: boolean;
  isCustom: boolean;
}> = [
  {
    code: 'CEO',
    name: 'CEO',
    description: 'Chief Executive Officer — full access to all operations',
    isSystem: true,
    isProtected: true,
    isCustom: false,
  },
  {
    code: 'CO_FOUNDER',
    name: 'Co-Founder',
    description:
      'Co-Founder — CEO-level read visibility, completely read-only. ' +
      'Must not simultaneously hold any other role. Backend-enforced.',
    isSystem: true,
    isProtected: true,
    isCustom: false,
  },
  {
    code: 'OPERATIONS_MANAGER',
    name: 'Operations Manager',
    description: 'Org-wide operational monitoring',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  // Marketing
  {
    code: 'MARKETING_HEAD',
    name: 'Marketing Head',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'PERFORMANCE_MARKETER',
    name: 'Performance Marketer',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  { code: 'DESIGNER', name: 'Designer', isSystem: true, isProtected: false, isCustom: false },
  // Sales
  {
    code: 'SALES_HEAD',
    name: 'Sales Head',
    description: 'All Sales leads, performance, reports',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'SALES_COUNSELLOR',
    name: 'Sales Counsellor',
    description: 'Assigned leads only; cannot reassign or override terminal stages',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  // Academics
  {
    code: 'ACADEMIC_HEAD',
    name: 'Academic Head',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'MENTOR',
    name: 'Mentor',
    description:
      'Student coordination, timetable, tutor feedback (daily + weekly mandatory rating)',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'DEMO_HEAD',
    name: 'Demo Head',
    description: 'Company-wide visibility across Demo bookings and sessions, oversee demo operations, coordinators, tutors, and reports',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'DEMO_ADMIN',
    name: 'Demo Admin',
    description: 'Operational administration of Demo bookings, coordinator assignments, schedules, tutor assignments, and reports',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'MENTORING_HEAD',
    name: 'Mentoring Head',
    description:
      'Mentoring Department head: allocation, reassignment, task oversight, exception review and final Phase 1 activation approval',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'DEMO_COUNSELOR',
    name: 'Demo Counselor',
    description: 'Completes tasks assigned by Mentors and the Mentoring Head; cannot verify stages',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'DEMO_COORDINATOR',
    name: 'Demo Coordinator',
    description: 'Tutor search, demo scheduling, post-demo feedback',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'TUTOR',
    name: 'Tutor',
    description: 'Execution-only: self-service for own profile, subjects, grades, availability',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  // Finance
  {
    code: 'FINANCE_HEAD',
    name: 'Finance Head',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'FINANCE_MANAGER',
    name: 'Finance Manager',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'FINANCE_EXECUTIVE',
    name: 'Finance Executive',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  // HR
  {
    code: 'HR_MANAGER',
    name: 'HR Manager',
    description:
      'All employees, custom role creation, permission management, suspend users, Tutor rate control',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'HR_EXECUTIVE',
    name: 'HR Executive',
    description:
      'Tutor recruitment and account creation; additional duties delegated by HR Manager',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'HR_ASSISTANT',
    name: 'HR Assistant',
    description: 'No fixed permissions; individual duties delegated by HR Manager',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'TUTOR_HEAD',
    name: 'Tutor Head',
    description:
      'Tutor Management department head — oversees all candidates, manager workloads, ' +
      'demo evaluations and recruitment reports. HR Manager / HR Executive act as Tutor Managers.',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
  {
    code: 'TUTOR_COORDINATOR',
    name: 'Tutor Coordinator',
    description:
      'Monitors the active tutors assigned to them, records class observations and conducts ' +
      'training Session 1. Sees only assigned tutors; no HR notes, bank details or exports.',
    isSystem: true,
    isProtected: false,
    isCustom: false,
  },
];

// =============================================================================
// PERMISSIONS
//
// isDelegatable:
//   true  = HR Manager may grant this to HR Assistant / HR Executive via UserPermission.
//   false = obtainable ONLY through role assignment.
//
// Non-delegatable includes: all role/system/security-level permissions,
// user.manage-status, employee.manage-status, tutor.rate.manage, reference.manage,
// audit.view, tutor.feedback.read, and all org-wide read permissions.
// =============================================================================

const PERMISSIONS: Array<{
  code: string;
  resource: string;
  action: string;
  description?: string;
  isDelegatable: boolean;
  /** Documentation flag only. The Permission model has no such column, and seedPermissions does not write it. */
  isProtected?: boolean;
}> = [
  // Slice 2F: Attendance
  { code: 'attendance.student.read', resource: 'attendance.student', action: 'read', description: 'Read student attendance', isDelegatable: false },
  { code: 'attendance.student.mark', resource: 'attendance.student', action: 'mark', description: 'Mark student attendance', isDelegatable: false },
  { code: 'attendance.student.correct', resource: 'attendance.student', action: 'correct', description: 'Correct student attendance', isDelegatable: false },
  { code: 'attendance.tutor.read', resource: 'attendance.tutor', action: 'read', description: 'Read tutor attendance', isDelegatable: false },
  { code: 'attendance.tutor.mark', resource: 'attendance.tutor', action: 'mark', description: 'Mark tutor attendance', isDelegatable: false },
  { code: 'attendance.tutor.correct', resource: 'attendance.tutor', action: 'correct', description: 'Correct tutor attendance', isDelegatable: false },
  { code: 'attendance.tutor.verify', resource: 'attendance.tutor', action: 'verify', description: 'Verify tutor attendance for payroll', isDelegatable: false },


  
    // ---------------------------------------------------------------------------
    // Employee Attendance & Work-Time (Slice 2G)
    // ---------------------------------------------------------------------------
    { code: 'attendance.action.own', resource: 'attendance.employee', action: 'action.own', description: 'Perform check-in, check-out, break start/end', isDelegatable: false },
    { code: 'attendance.read.own', resource: 'attendance.employee', action: 'read.own', description: 'Read own attendance history', isDelegatable: false },
    { code: 'attendance.read.team', resource: 'attendance.employee', action: 'read.team', description: 'Read team attendance history', isDelegatable: false },
    { code: 'attendance.correct', resource: 'attendance.employee', action: 'correct', description: 'Correct historical attendance records', isDelegatable: false },
    { code: 'attendance.settings.manage', resource: 'attendance.employee', action: 'settings.manage', description: 'Manage global working schedule', isDelegatable: false },
    { code: 'leave.request.own', resource: 'leave', action: 'request.own', description: 'Submit and view own leave requests', isDelegatable: false },
    { code: 'leave.read.all', resource: 'leave', action: 'read.all', description: 'Read all employee leave requests', isDelegatable: true },
    { code: 'leave.manage', resource: 'leave', action: 'manage', description: 'Approve or reject employee leave requests', isDelegatable: false },
    { code: 'attendance.unlock.leave', resource: 'attendance.employee', action: 'unlock.leave', description: 'Unlock attendance check-in for an employee on approved leave', isDelegatable: false },

    // ---------------------------------------------------------------------------
  // Finance (Slice 2E)
  // ---------------------------------------------------------------------------
  { code: 'finance.invoice.create', resource: 'invoice', action: 'create', isDelegatable: true },
  { code: 'finance.invoice.read', resource: 'invoice', action: 'read', isDelegatable: true },
  { code: 'finance.invoice.issue', resource: 'invoice', action: 'issue', isDelegatable: true },
  { code: 'finance.invoice.void', resource: 'invoice', action: 'void', isDelegatable: true },
  
  { code: 'finance.payment.create', resource: 'payment', action: 'create', isDelegatable: true },
  { code: 'finance.payment.read', resource: 'payment', action: 'read', isDelegatable: true },
  { code: 'finance.payment.reverse', resource: 'payment', action: 'reverse', isDelegatable: false },
  
  { code: 'finance.refund.request', resource: 'refund', action: 'request', isDelegatable: true },
  { code: 'finance.refund.approve', resource: 'refund', action: 'approve', isDelegatable: false },
  { code: 'finance.refund.execute', resource: 'refund', action: 'execute', isDelegatable: false },
  { code: 'finance.refund.read', resource: 'refund', action: 'read', isDelegatable: true },
  
  { code: 'finance.receipt.read', resource: 'receipt', action: 'read', isDelegatable: true },
  { code: 'finance.report.read', resource: 'finance_report', action: 'read', isDelegatable: false },

  // Finance module foundation (Phase 0). See docs/finance/PLAN.md.
  { code: 'finance.dashboard.read', resource: 'finance_dashboard', action: 'read', description: 'View the Finance dashboard and pending work', isDelegatable: false },
  { code: 'finance.account.read', resource: 'finance_account', action: 'read', description: 'View bank/cash accounts, balances and ledger', isDelegatable: false },
  { code: 'finance.account.manage', resource: 'finance_account', action: 'manage', description: 'Create and edit bank/cash accounts', isDelegatable: false },
  { code: 'finance.account.close', resource: 'finance_account', action: 'close', description: 'Approve closing or deactivating an account', isDelegatable: false },
  { code: 'finance.ledger.post', resource: 'finance_ledger', action: 'post', description: 'Record direct bank/cash transactions', isDelegatable: false },
  { code: 'finance.ledger.reverse', resource: 'finance_ledger', action: 'reverse', description: 'Approve ledger reversals and adjustments', isDelegatable: false },
  { code: 'finance.transfer.create', resource: 'finance_transfer', action: 'create', description: 'Prepare and confirm internal transfers', isDelegatable: false },
  { code: 'finance.transfer.approve', resource: 'finance_transfer', action: 'approve', description: 'Approve transfers above limits', isDelegatable: false },
  { code: 'finance.exchange-rate.manage', resource: 'finance_exchange_rate', action: 'manage', description: 'Enter exchange rates', isDelegatable: false },
  { code: 'finance.reconciliation.manage', resource: 'finance_reconciliation', action: 'manage', description: 'Import bank statements, match entries and prepare reconciliations', isDelegatable: false },
  { code: 'finance.reconciliation.approve', resource: 'finance_reconciliation', action: 'approve', description: 'Review and close reconciled periods', isDelegatable: false },
  { code: 'finance.bill.create.sales', resource: 'finance_bill', action: 'create.sales', description: 'Create bills for new sales', isDelegatable: false },
  { code: 'finance.bill.create.academics', resource: 'finance_bill', action: 'create.academics', description: 'Create recurring tuition bills', isDelegatable: false },
  { code: 'finance.bill.read.all', resource: 'finance_bill', action: 'read.all', description: 'View every bill', isDelegatable: false },
  { code: 'finance.bill.read.sales', resource: 'finance_bill', action: 'read.sales', description: 'View all Sales bills', isDelegatable: false },
  { code: 'finance.bill.read.academics', resource: 'finance_bill', action: 'read.academics', description: 'View all Academics bills', isDelegatable: false },
  { code: 'finance.bill.update', resource: 'finance_bill', action: 'update', description: 'Correct a bill you created, or any bill of a department you can see', isDelegatable: false },
  { code: 'finance.bill.cancel', resource: 'finance_bill', action: 'cancel', description: 'Cancel a bill with no verified payments', isDelegatable: false },
  { code: 'finance.receivable.read', resource: 'finance_receivable', action: 'read', description: 'View all outstanding bills and unbilled amounts', isDelegatable: false },
  { code: 'finance.receivable.work', resource: 'finance_receivable', action: 'work', description: 'See receivables assigned to you and record follow-ups', isDelegatable: false },
  { code: 'finance.receivable.assign', resource: 'finance_receivable', action: 'assign', description: 'Assign a receivable to an employee or department', isDelegatable: false },
  { code: 'finance.receivable.unbilled', resource: 'finance_receivable', action: 'unbilled', description: 'Record and close unbilled outstanding amounts', isDelegatable: false },
  { code: 'finance.student-account.read', resource: 'finance_student_account', action: 'read', description: 'View student accounts (bills, payments, hours)', isDelegatable: false },
  { code: 'finance.payroll.variable.approve', resource: 'finance_payroll', action: 'variable.approve', description: "Approve variable pay (incentives, commissions, overtime) for your department's employees", isDelegatable: false },
  { code: 'finance.student-account.read.own', resource: 'finance_student_account', action: 'read.own', description: 'View the accounts of students assigned to you as Mentor', isDelegatable: false },
  { code: 'finance.hours-exception.create', resource: 'finance_hours_exception', action: 'create', description: 'Record excess hours as not chargeable', isDelegatable: false },
  { code: 'finance.hours-alert.receive', resource: 'finance_hours_alert', action: 'receive', description: 'Receive zero-hour, negative-hour and missing-bill alerts', isDelegatable: false },
  { code: 'finance.hours-alert.run', resource: 'finance_hours_alert', action: 'run', description: 'Check every student for hour alerts', isDelegatable: false },
  { code: 'finance.expense.create', resource: 'finance_expense', action: 'create', description: 'Record expenses in Finance', isDelegatable: false },
  { code: 'finance.expense.submit', resource: 'finance_expense', action: 'submit', description: 'Submit a department expense for Finance to verify', isDelegatable: false },
  { code: 'finance.expense.read', resource: 'finance_expense', action: 'read', description: 'View all expenses', isDelegatable: false },
  { code: 'finance.expense.verify', resource: 'finance_expense', action: 'verify', description: 'Verify, return or reject expenses', isDelegatable: false },
  { code: 'finance.expense.approve', resource: 'finance_expense', action: 'approve', description: 'Approve expenses above the approval limit', isDelegatable: false },
  { code: 'finance.expense.pay', resource: 'finance_expense', action: 'pay', description: 'Record payment of a verified expense', isDelegatable: false },
  { code: 'finance.expense.cancel', resource: 'finance_expense', action: 'cancel', description: 'Cancel a verified expense with no payments', isDelegatable: false },
  { code: 'finance.expense.reverse-payment', resource: 'finance_expense', action: 'reverse-payment', description: 'Reverse an expense payment', isDelegatable: false },
  { code: 'finance.refund.read', resource: 'finance_refund', action: 'read', description: 'View refund requests', isDelegatable: false },
  { code: 'finance.refund.request', resource: 'finance_refund', action: 'request', description: 'Ask for money to be given back to a student', isDelegatable: false },
  { code: 'finance.refund.decide', resource: 'finance_refund', action: 'decide', description: 'Approve or reject a refund request', isDelegatable: false },
  { code: 'finance.tutor-payment.read', resource: 'finance_tutor_payment', action: 'read', description: 'View tutor payment statements', isDelegatable: false },
  { code: 'finance.tutor-payment.prepare', resource: 'finance_tutor_payment', action: 'prepare', description: 'Prepare tutor payment statements from verified classes', isDelegatable: false },
  { code: 'finance.tutor-payment.review', resource: 'finance_tutor_payment', action: 'review', description: 'Adjust, return and finalize tutor payment statements', isDelegatable: false },
  { code: 'finance.payroll.read', resource: 'finance_payroll', action: 'read', description: 'View payroll runs, payslips and salary terms', isDelegatable: false },
  { code: 'finance.payroll.terms', resource: 'finance_payroll', action: 'terms', description: 'Set salary terms for employees (HR)', isDelegatable: false },
  { code: 'finance.payroll.prepare', resource: 'finance_payroll', action: 'prepare', description: 'Prepare payroll runs and add one-off items', isDelegatable: false },
  { code: 'finance.payroll.finalize', resource: 'finance_payroll', action: 'finalize', description: 'Review, return and finalize payroll runs', isDelegatable: false },
  { code: 'finance.advance.request', resource: 'finance_advance', action: 'request', description: 'Request a salary advance for an employee', isDelegatable: false },
  { code: 'finance.advance.approve', resource: 'finance_advance', action: 'approve', description: 'Approve or reject a salary advance', isDelegatable: false },
  { code: 'finance.advance.pay', resource: 'finance_advance', action: 'pay', description: 'Pay an approved salary advance', isDelegatable: false },
  { code: 'finance.advance.read', resource: 'finance_advance', action: 'read', description: 'View salary advances', isDelegatable: false },
  { code: 'finance.borrowing.read', resource: 'finance_borrowing', action: 'read', description: 'View money the company borrowed or lent', isDelegatable: false },
  { code: 'finance.borrowing.manage', resource: 'finance_borrowing', action: 'manage', description: 'Record money borrowed or lent, repayments and reversals', isDelegatable: false },
  { code: 'finance.submission.create', resource: 'finance_submission', action: 'create', description: 'Submit payment details and evidence against a bill', isDelegatable: false },
  { code: 'finance.submission.read', resource: 'finance_submission', action: 'read', description: 'View payment submissions', isDelegatable: false },
  { code: 'finance.submission.verify', resource: 'finance_submission', action: 'verify', description: 'Verify, return or reject payment submissions', isDelegatable: false },
  { code: 'finance.collection.read', resource: 'finance_collection', action: 'read', description: 'View verified collections', isDelegatable: false },
  { code: 'finance.collection.reverse', resource: 'finance_collection', action: 'reverse', description: 'Reverse a verified collection', isDelegatable: false },
  { code: 'finance.team.permissions.manage', resource: 'finance_team', action: 'permissions.manage', description: 'Give or take away Finance permissions for Finance Managers and Executives', isDelegatable: false },

  // ---------------------------------------------------------------------------
  // Quotations (Slice 4)
  // ---------------------------------------------------------------------------
  { code: 'quotation.create', resource: 'quotation', action: 'create', description: 'Generate quotations', isDelegatable: false },
  { code: 'quotation.read', resource: 'quotation', action: 'read', description: 'Read quotations', isDelegatable: false },
  { code: 'quotation.update', resource: 'quotation', action: 'update', description: 'Update quotations', isDelegatable: false },
  // Finance sees quotations Sales sent and accepts them after checking the payment screenshot (owner decision 2026-12-15).
  { code: 'quotation.finance.read', resource: 'quotation', action: 'finance.read', description: 'See quotations sent to Finance', isDelegatable: false },
  { code: 'quotation.finance.accept', resource: 'quotation', action: 'finance.accept', description: 'Accept quotations sent to Finance', isDelegatable: false },
  { code: 'pricing.manage', resource: 'pricing', action: 'manage', description: 'Manage pricing slabs and exceptional rates', isDelegatable: false },

  // ---------------------------------------------------------------------------
  // Demo (Slice 2D)
  // ---------------------------------------------------------------------------
  {
    code: 'demo.book',
    resource: 'demo',
    action: 'book',
    description: 'Book a demo for permitted leads',
    isDelegatable: false,
  },
  {
    code: 'demo.read_own',
    resource: 'demo',
    action: 'read_own',
    description: 'Read permitted team/own demos',
    isDelegatable: false,
  },
  {
    code: 'demo.manage_team',
    resource: 'demo',
    action: 'manage_team',
    description: 'Manage/Reschedule/Cancel demos for team',
    isDelegatable: false,
  },
  {
    code: 'demo.cancel_own',
    resource: 'demo',
    action: 'cancel_own',
    description: 'Cancel own booked demo (before assignment)',
    isDelegatable: false,
  },
  {
    code: 'demo.reschedule_own',
    resource: 'demo',
    action: 'reschedule_own',
    description: 'Reschedule own booked demo (before assignment)',
    isDelegatable: false,
  },
  {
    code: 'demo.reschedule',
    resource: 'demo',
    action: 'reschedule',
    description: 'Reschedule any permitted demo (demo operations)',
    isDelegatable: false,
  },
  {
    // Owner decision 2026-12-11: the Demo Head keeps the list of saved meeting links (Link 1, Link 2, ...).
    code: 'demo.meeting_link.manage',
    resource: 'demo.meeting_link',
    action: 'manage',
    description: 'Add, edit and switch off the saved meeting links the Demo team picks for demos',
    isDelegatable: false,
  },
  {
    code: 'demo.cancel',
    resource: 'demo',
    action: 'cancel',
    description: 'Cancel any permitted demo (demo operations)',
    isDelegatable: false,
  },
  {
    code: 'demo.manage_all',
    resource: 'demo',
    action: 'manage_all',
    description: 'Demo Coordinator full operational management',
    isDelegatable: false,
  },
  {
    code: 'demo.assign_tutor',
    resource: 'demo',
    action: 'assign_tutor',
    description: 'Demo Coordinator assign tutor',
    isDelegatable: false,
  },
  {
    code: 'demo.read',
    resource: 'demo',
    action: 'read',
    description: 'Read all demos',
    isDelegatable: false,
  },
  {
    code: 'demo.read_assigned',
    resource: 'demo',
    action: 'read_assigned',
    description: 'Tutor read assigned demos',
    isDelegatable: false,
  },
  {
    code: 'demo.complete',
    resource: 'demo',
    action: 'complete',
    description: 'Tutor complete demo & submit feedback',
    isDelegatable: false,
  },
  {
    code: 'demo.mark_exceptions',
    resource: 'demo',
    action: 'mark_exceptions',
    description: 'Mark NO_SHOW, FALLBACK completion',
    isDelegatable: false,
  },
  {
    code: 'demo.manage_operations',
    resource: 'demo',
    action: 'manage_operations',
    description: 'Operational administration of demo bookings, schedules, and tutor assignments',
    isDelegatable: false,
  },
  {
    code: 'demo.read_all',
    resource: 'demo',
    action: 'read_all',
    description: 'View all demo bookings and sessions company-wide',
    isDelegatable: false,
  },
  {
    code: 'demo.reports.company',
    resource: 'demo',
    action: 'reports.company',
    description: 'Access company-wide demo reports and conversion metrics',
    isDelegatable: false,
  },
  {
    code: 'demo.reports.operational',
    resource: 'demo',
    action: 'reports.operational',
    description: 'Access operational demo reports and coordinator metrics',
    isDelegatable: false,
  },
  {
    code: 'demo.approve_exception',
    resource: 'demo',
    action: 'approve_exception',
    description: 'Approve or reject demo session exceptions (Academic Head / Operations Manager only)',
    isDelegatable: false,
  },
  {
    code: 'demo.coordinate',
    resource: 'demo',
    action: 'coordinate',
    description: 'Coordinate assigned demo bookings and record attendances',
    isDelegatable: false,
  },

  // ── User management ───────────────────────────────────────────────────────
  {
    code: 'roundrobin.read',
    resource: 'roundrobin',
    action: 'read',
    description: 'View round robin state',
    isDelegatable: false,
  },
  {
    code: 'roundrobin.manage',
    resource: 'roundrobin',
    action: 'manage',
    description: 'Manage round robin pool and configuration',
    isDelegatable: false,
  },

  {
    code: 'user.read',
    resource: 'user',
    action: 'read',
    description: 'View user accounts',
    isDelegatable: true,
  },
  {
    code: 'user.create',
    resource: 'user',
    action: 'create',
    description: 'Create user + employee atomically',
    isDelegatable: false,
  },
  {
    code: 'user.update',
    resource: 'user',
    action: 'update',
    description: 'Update user profile fields',
    isDelegatable: true,
  },
  {
    code: 'user.manage-status',
    resource: 'user',
    action: 'manage-status',
    description: 'Activate, deactivate, or suspend user accounts',
    isDelegatable: false,
  },
  {
    code: 'user.reset-password',
    resource: 'user',
    action: 'reset-password',
    description: 'Force password reset for a user',
    isDelegatable: true,
  },
  {
    code: 'user.read-all',
    resource: 'user',
    action: 'read-all',
    description: 'Org-wide user list (not scoped to department)',
    isDelegatable: false,
  },

  // ── Employee ──────────────────────────────────────────────────────────────
  {
    code: 'employee.read',
    resource: 'employee',
    action: 'read',
    description: 'View employee profiles',
    isDelegatable: true,
  },
  {
    code: 'employee.create',
    resource: 'employee',
    action: 'create',
    description: 'Create an employee record',
    isDelegatable: false,
  },
  {
    code: 'employee.update',
    resource: 'employee',
    action: 'update',
    description: 'Update HR profile fields',
    isDelegatable: true,
  },
  {
    code: 'employee.manage-status',
    resource: 'employee',
    action: 'manage-status',
    description: 'Change employment lifecycle status (probation, active, notice, suspension, termination)',
    isDelegatable: false,
  },
  {
    code: 'employee.history.read',
    resource: 'employee',
    action: 'history.read',
    description: 'View confidential employee lifecycle and status change history',
    isDelegatable: false,
  },
  {
    code: 'employee.read-all',
    resource: 'employee',
    action: 'read-all',
    description: 'Org-wide employee list',
    isDelegatable: false,
  },
  {
    code: 'compensation.read',
    resource: 'compensation',
    action: 'read',
    description: 'View employee compensation, salary and bank payment details',
    isDelegatable: false,
  },
  {
    code: 'compensation.manage',
    resource: 'compensation',
    action: 'manage',
    description: 'Submit employee compensation change requests',
    isDelegatable: false,
  },
  {
    code: 'compensation.approve',
    resource: 'compensation',
    action: 'approve',
    description: 'Approve or reject employee compensation changes (CEO only)',
    isDelegatable: false,
    isProtected: true,
  },

  // ── Payroll & Tutor Payables ───────────────────────────────────────────────
  {
    code: 'payroll.run.read',
    resource: 'payroll',
    action: 'read',
    description: 'View employee payroll runs and item details',
    isDelegatable: false,
  },
  {
    code: 'payroll.run.manage',
    resource: 'payroll',
    action: 'manage',
    description: 'Create and update draft employee payroll runs',
    isDelegatable: false,
  },
  {
    code: 'payroll.run.finalize',
    resource: 'payroll',
    action: 'finalize',
    description: 'Finalize employee payroll runs',
    isDelegatable: false,
  },
  {
    code: 'payroll.payment.manage',
    resource: 'payroll.payment',
    action: 'manage',
    description: 'Record payment details for finalized payroll and tutor payable items',
    isDelegatable: false,
  },
  {
    code: 'tutor.payable.read',
    resource: 'tutor.payable',
    action: 'read',
    description: 'View tutor payable runs and item details',
    isDelegatable: false,
  },
  {
    code: 'tutor.payable.manage',
    resource: 'tutor.payable',
    action: 'manage',
    description: 'Create and recalculate draft tutor payable runs',
    isDelegatable: false,
  },
  {
    code: 'tutor.payable.finalize',
    resource: 'tutor.payable',
    action: 'finalize',
    description: 'Finalize tutor payable runs',
    isDelegatable: false,
  },

  // ── Workforce Planning & Vacancies ─────────────────────────────────────────
  {
    code: 'vacancy.read',
    resource: 'vacancy',
    action: 'read',
    description: 'View workforce requirements and vacancy records',
    isDelegatable: true,
  },
  {
    code: 'vacancy.create',
    resource: 'vacancy',
    action: 'create',
    description: 'Create draft workforce vacancy records',
    isDelegatable: false,
  },
  {
    code: 'vacancy.update',
    resource: 'vacancy',
    action: 'update',
    description: 'Update draft or open vacancy details',
    isDelegatable: false,
  },
  {
    code: 'vacancy.approve',
    resource: 'vacancy',
    action: 'approve',
    description: 'Approve or reject vacancy requests',
    isDelegatable: false,
  },
  {
    code: 'vacancy.manage-status',
    resource: 'vacancy',
    action: 'manage-status',
    description: 'Transition vacancy status (Open, On Hold, Filled, Cancel)',
    isDelegatable: false,
  },

  // ── Candidate Selection & Offers (HR Phase 5) ──────────────────────────────
  {
    code: 'candidate.read',
    resource: 'candidate',
    action: 'read',
    description: 'View candidates and vacancy applications',
    isDelegatable: true,
  },
  {
    code: 'candidate.manage',
    resource: 'candidate',
    action: 'manage',
    description: 'Create and update candidates and applications',
    isDelegatable: false,
  },
  {
    code: 'candidate.interview.manage',
    resource: 'candidate',
    action: 'interview.manage',
    description: 'Schedule interviews and record interview evaluations',
    isDelegatable: false,
  },
  {
    code: 'candidate.interview.feedback-read',
    resource: 'candidate',
    action: 'interview.feedback-read',
    description: 'View confidential interview ratings, scores, and feedback',
    isDelegatable: false,
  },
  {
    code: 'offer.read',
    resource: 'offer',
    action: 'read',
    description: 'View job offers and offered compensation details',
    isDelegatable: false,
  },
  {
    code: 'offer.manage',
    resource: 'offer',
    action: 'manage',
    description: 'Draft, revise, and submit job offers for approval',
    isDelegatable: false,
  },
  {
    code: 'offer.approve',
    resource: 'offer',
    action: 'approve',
    description: 'Approve or reject job offers (HR Manager / CEO)',
    isDelegatable: false,
  },
  {
    code: 'offer.status.manage',
    resource: 'offer',
    action: 'manage-status',
    description: 'Record offer sent, response (accepted/declined), withdrawal, or expiry',
    isDelegatable: false,
  },

  // ── Employee Onboarding & Probation (HR Phase 6) ───────────────────────────
  {
    code: 'onboarding.read',
    resource: 'onboarding',
    action: 'read',
    description: 'View onboarding cases, documents, and task checklists',
    isDelegatable: true,
  },
  {
    code: 'onboarding.manage',
    resource: 'onboarding',
    action: 'manage',
    description: 'Create onboarding cases, manage tasks, and upload documents',
    isDelegatable: false,
  },
  {
    code: 'onboarding.verify',
    resource: 'onboarding',
    action: 'verify',
    description: 'Verify or reject candidate onboarding documents',
    isDelegatable: false,
  },
  {
    code: 'onboarding.finalize',
    resource: 'onboarding',
    action: 'finalize',
    description: 'Finalize onboarding, convert candidate to employee, and trigger initial compensation approval',
    isDelegatable: false,
  },
  {
    code: 'probation.read',
    resource: 'probation',
    action: 'read',
    description: 'View employee probation details and reviews',
    isDelegatable: true,
  },
  {
    code: 'probation.manage',
    resource: 'probation',
    action: 'manage',
    description: 'Record probation reviews, extend probation, or initiate confirmation/termination',
    isDelegatable: false,
  },

  // ── Performance Management (HR Phase 7) ──────────────────────────────────
  {
    code: 'performance.read.all',
    resource: 'performance',
    action: 'read.all',
    description: 'View company-wide performance cycles, reviews, goals, and improvement plans',
    isDelegatable: false,
  },
  {
    code: 'performance.read.team',
    resource: 'performance',
    action: 'read.team',
    description: 'View team performance reviews, goals, and improvement plans within departmental scope',
    isDelegatable: true,
  },
  {
    code: 'performance.read.own',
    resource: 'performance',
    action: 'read.own',
    description: 'View own performance reviews, goals, and assigned improvement plans',
    isDelegatable: true,
  },
  {
    code: 'performance.cycle.manage',
    resource: 'performance',
    action: 'cycle.manage',
    description: 'Create and manage performance review cycles and deadlines',
    isDelegatable: false,
  },
  {
    code: 'performance.goal.manage',
    resource: 'performance',
    action: 'goal.manage',
    description: 'Create and update employee goals, KPIs, targets, and progress',
    isDelegatable: true,
  },
  {
    code: 'performance.review.create',
    resource: 'performance',
    action: 'review.create',
    description: 'Create and initiate performance reviews for employees',
    isDelegatable: true,
  },
  {
    code: 'performance.review.evaluate',
    resource: 'performance',
    action: 'review.evaluate',
    description: 'Evaluate performance, record ratings, manager feedback, and confidential internal notes',
    isDelegatable: true,
  },
  {
    code: 'performance.review.finalize',
    resource: 'performance',
    action: 'review.finalize',
    description: 'Finalize and complete performance reviews (enforces separation of duties)',
    isDelegatable: false,
  },
  {
    code: 'performance.review.acknowledge',
    resource: 'performance',
    action: 'review.acknowledge',
    description: 'Acknowledge receipt of own finalized performance review and submit comments',
    isDelegatable: true,
  },
  {
    code: 'performance.review.amend',
    resource: 'performance',
    action: 'review.amend',
    description: 'Amend completed performance reviews with mandatory audit trail',
    isDelegatable: false,
  },
  {
    code: 'performance.pip.manage',
    resource: 'performance',
    action: 'pip.manage',
    description: 'Create, monitor, and transition Performance Improvement Plans',
    isDelegatable: false,
  },

  {
    code: 'god-view.enter',
    resource: 'system',
    action: 'god-view',
    description: 'Enter read-only God View as another user',
    isDelegatable: false,
  },

  // ── Departments ───────────────────────────────────────────────────────────
  {
    code: 'department.read',
    resource: 'department',
    action: 'read',
    description: 'View departments',
    isDelegatable: false,
  },
  {
    code: 'department.manage',
    resource: 'department',
    action: 'manage',
    description: 'Deactivate/reactivate departments',
    isDelegatable: false,
  },

  // ── Roles ─────────────────────────────────────────────────────────────────
  {
    code: 'role.read',
    resource: 'role',
    action: 'read',
    description: 'View roles and their permission sets',
    isDelegatable: false,
  },
  {
    code: 'roundrobin.history.read.own',
    resource: 'roundrobin.history',
    action: 'read.own',
    description: 'Read own distribution history',
    isDelegatable: false,
  },
  {
    code: 'roundrobin.history.read.team',
    resource: 'roundrobin.history',
    action: 'read.team',
    description: 'Read team distribution history',
    isDelegatable: false,
  },
  {
    code: 'roundrobin.history.read.all',
    resource: 'roundrobin.history',
    action: 'read.all',
    description: 'Read all distribution history',
    isDelegatable: false,
  },
  {
    code: 'role.create',
    resource: 'role',
    action: 'create',
    description: 'Create custom roles',
    isDelegatable: false,
  },
  {
    code: 'role.manage',
    resource: 'role',
    action: 'manage',
    description: 'Add/remove permissions from roles',
    isDelegatable: false,
  },
  {
    code: 'role.assign',
    resource: 'role',
    action: 'assign',
    description: 'Assign/revoke roles from users',
    isDelegatable: false,
  },

  // ── Reference data ────────────────────────────────────────────────────────
  {
    code: 'reference.manage',
    resource: 'reference',
    action: 'manage',
    description: 'Create/update/deactivate Subject, Grade, Curriculum entries',
    isDelegatable: false,
  },

  // ── Tutor recruitment ─────────────────────────────────────────────────────
  
  
  

  
    {
      code: 'tutor_lead.read',
      resource: 'tutor_lead',
      action: 'read',
      description: 'View tutor leads and their history',
      isDelegatable: true,
    },
    {
      code: 'tutor_lead.manage',
      resource: 'tutor_lead',
      action: 'manage',
      description: 'Create/update tutor leads, change stages, record calls/demos, convert to tutor',
      isDelegatable: true,
    },
    {
      code: 'tutor_lead.training.read',
      resource: 'tutor_lead_training',
      action: 'read',
      description: 'View tutor lead training sessions',
      isDelegatable: true,
    },
    {
      code: 'tutor_lead.training.manage',
      resource: 'tutor_lead_training',
      action: 'manage',
      description: 'Create and update tutor lead training sessions',
      isDelegatable: true,
    },
    {
      code: 'tutor_hr.settings.manage',
      resource: 'tutor_hr_settings',
      action: 'manage',
      description: 'Manage mother tongues and communication languages',
      isDelegatable: false,
    },
    // Granular tutor lead permissions (P2 — more precise than tutor_lead.manage)
    {
      code: 'tutor_lead.create',
      resource: 'tutor_lead',
      action: 'create',
      description: 'Create new tutor leads in the HR pipeline',
      isDelegatable: true,
    },
    {
      code: 'tutor_lead.update',
      resource: 'tutor_lead',
      action: 'update',
      description: 'Edit tutor lead profile fields (name, experience, subjects, etc.)',
      isDelegatable: true,
    },
    {
      code: 'tutor_lead.stage.update',
      resource: 'tutor_lead',
      action: 'stage.update',
      description: 'Change the pipeline stage of a tutor lead',
      isDelegatable: true,
    },
    {
      code: 'tutor_lead.approve',
      resource: 'tutor_lead',
      action: 'approve',
      description: 'Approve a READY_FOR_ASSIGNMENT tutor lead and create their Tutor Profile',
      isDelegatable: false,
    },

    // Tutor Management — Hiring (department-level oversight; record-level scoping enforced in services)
    {
      code: 'tutor_hiring.read-all',
      resource: 'tutor_hiring',
      action: 'read-all',
      description: 'View all candidates, demos and manager workloads across the Tutor Hiring department',
      isDelegatable: false,
    },
    {
      code: 'tutor_hiring.reassign',
      resource: 'tutor_hiring',
      action: 'reassign',
      description: 'Reassign a demo or candidate to another staff member (reason required)',
      isDelegatable: true,
    },
    {
      code: 'tutor_hiring.report',
      resource: 'tutor_hiring',
      action: 'report',
      description: 'View recruitment reports (enquiries, sources, outcomes, ad spend)',
      isDelegatable: true,
    },
    // Tutor Management — Tutor Coordination
    {
      code: 'tutor_coordination.read',
      resource: 'tutor_coordination',
      action: 'read',
      description: 'View your assigned tutors, their observations and assignment history',
      isDelegatable: true,
    },
    {
      code: 'tutor_coordination.observe',
      resource: 'tutor_coordination',
      action: 'observe',
      description: 'Record class observations for your assigned tutors (read-only once saved)',
      isDelegatable: true,
    },
    {
      code: 'tutor_coordination.manage',
      resource: 'tutor_coordination',
      action: 'manage',
      description: 'Head of Tutor Management: all coordinators and tutors, assign/reassign/unassign, edit and hide observations',
      isDelegatable: false,
    },
    // Tutor Management — Tutor profile
    {
      code: 'tutor_hr.profile.read',
      resource: 'tutor_hr_profile',
      action: 'read',
      description: 'View tutor profiles (bank account number masked unless you can manage profiles)',
      isDelegatable: true,
    },
    {
      code: 'tutor_hr.profile.manage',
      resource: 'tutor_hr_profile',
      action: 'manage',
      description: 'Edit tutor profiles, qualifications and status (HR Staff and HR Head)',
      isDelegatable: false,
    },
    {
      code: 'tutor_hr.notes.manage',
      resource: 'tutor_hr_notes',
      action: 'manage',
      description: 'View and write confidential HR Internal Notes and the HR-only History & Status',
      isDelegatable: false,
    },
    // Tutor Management — Tutors
    {
      code: 'tutor_hr.ready_for_assignment',
      resource: 'tutor_hr',
      action: 'ready_for_assignment',
      description: 'Final verification: mark a trainee Ready for Assignment, creating the tutor account and Tutor ID',
      isDelegatable: false,
    },
    {
      code: 'tutor_hr.tutors.read',
      resource: 'tutor_hr_tutors',
      action: 'read',
      description: 'View the Tutors list (Tutor ID, contact, status, verification date)',
      isDelegatable: true,
    },
    // Tutor Management — Training (two compulsory onboarding sessions)
    {
      code: 'tutor_training.read',
      resource: 'tutor_training',
      action: 'read',
      description: 'View training sessions, participants, attendance and trainee progress',
      isDelegatable: true,
    },
    {
      code: 'tutor_training.schedule',
      resource: 'tutor_training',
      action: 'schedule',
      description: 'Schedule and reschedule training sessions (Head of Tutor Management)',
      isDelegatable: false,
    },
    {
      code: 'tutor_training.participants',
      resource: 'tutor_training',
      action: 'participants',
      description: 'Add Hired trainees to training sessions, including repeat sessions (HR Staff)',
      isDelegatable: true,
    },
    {
      code: 'tutor_training.record',
      resource: 'tutor_training',
      action: 'record',
      description: 'Record attendance and task completion for sessions you conduct',
      isDelegatable: true,
    },
    {
      code: 'tutor_training.override',
      resource: 'tutor_training',
      action: 'override',
      description: 'Record attendance for any session and correct recorded attendance (previous values kept)',
      isDelegatable: false,
    },
    {
      code: 'tutor_hiring.override',
      resource: 'tutor_hiring',
      action: 'override',
      description: 'Act in place of a demo conductor: record attendance, submit the evaluation or record the candidate decision',
      isDelegatable: false,
    },
    // Tutor Management — Pay Slabs (Payroll PDF). Granted to HR_MANAGER and HR_EXECUTIVE only.
    {
      code: 'tutor_hr.pay_slab.read',
      resource: 'tutor_hr_pay_slab',
      action: 'read',
      description: 'View salary slabs and their grade-wise rates',
      isDelegatable: false,
    },
    {
      code: 'tutor_hr.pay_slab.create',
      resource: 'tutor_hr_pay_slab',
      action: 'create',
      description: 'Create salary slabs (a slab can never be edited or deleted afterwards)',
      isDelegatable: false,
    },
    {
      code: 'tutor_hr.pay_slab.assign',
      resource: 'tutor_hr_pay_slab',
      action: 'assign',
      description: 'Assign a salary slab to a tutor, change it from next month, or cancel a waiting change',
      isDelegatable: false,
    },
    {
      code: 'tutor_hr.tutor_salary.view',
      resource: 'tutor_hr_tutor_salary',
      action: 'view',
      description: 'View the Salary tab on a tutor profile (slab, rates and slab history)',
      isDelegatable: false,
    },
    {
      code: 'tutor_hiring.settings',
      resource: 'tutor_hiring',
      action: 'settings',
      description: 'Manage lead sources, advertising spend entries and the hiring working-hours schedule',
      isDelegatable: false,
    },

    // ── Tutor profile ─────────────────────────────────────────────────────────
  {
    code: 'tutor.profile.read',
    resource: 'tutor.profile',
    action: 'read',
    description: 'View tutor profile, capability, and availability',
    isDelegatable: true,
  },
  {
    code: 'tutor.portal.read',
    resource: 'tutor.portal',
    action: 'read',
    description: 'Open the tutor portal: the tutor\'s own classes and records, and no one else\'s',
    isDelegatable: false,
  },
  {
    code: 'tutor.profile.manage',
    resource: 'tutor.profile',
    action: 'manage',
    description: 'Manage all HR-owned tutor profile fields',
    isDelegatable: true,
  },
  {
    code: 'tutor.rate.read',
    resource: 'tutor.rate',
    action: 'read',
    description: 'View tutor hourly rate records',
    isDelegatable: false,
  },
  {
    code: 'tutor.rate.manage',
    resource: 'tutor.rate',
    action: 'manage',
    description: 'Set or change tutor hourly rate (HR Manager only)',
    isDelegatable: false,
  },
  {
    code: 'tutor.rate.approve',
    resource: 'tutor.rate',
    action: 'approve',
    description: 'Approve or reject tutor rate change requests (CEO only)',
    isDelegatable: false,
    isProtected: true,
  },

  // ── Tutor self-service ────────────────────────────────────────────────────
  {
    code: 'tutor.self.update',
    resource: 'tutor.self',
    action: 'update',
    description: 'Tutor updates own permitted fields (bio, subjects, grades, availability)',
    isDelegatable: false,
  },

  // ── Tutor feedback ────────────────────────────────────────────────────────
  // isDelegatable = false: HR Assistant must NOT have access to feedback.
  // HR Manager cannot delegate this permission.
  {
    code: 'tutor.feedback.read',
    resource: 'tutor.feedback',
    action: 'read',
    description: 'Read internal tutor feedback (Mentor/Demo Coordinator notes)',
    isDelegatable: false,
  },
  {
    // Owner decision 2026-12-11: everything about a tutor in one place for the CEO, HR, the Tutor Head and all Mentors.
    // Internal: never granted to tutors.
    code: 'tutor.record.read',
    resource: 'tutor.record',
    action: 'read',
    description: "Read a tutor's full record: demo reviews, observations, Mentor feedback, review notes and complaints",
    isDelegatable: false,
  },
  {
    code: 'tutor.feedback.create',
    resource: 'tutor.feedback',
    action: 'create',
    description: 'Submit tutor feedback (Mentor and Demo Coordinator only)',
    isDelegatable: false,
  },

  // 🚀 Audit 🚀
  {
    code: 'audit.view',
    resource: 'audit',
    action: 'view',
    description: 'Read the audit log',
    isDelegatable: false,
  },
  {
    code: 'report.view',
    resource: 'report',
    action: 'view',
    description: 'View standard operational reports',
    isDelegatable: false,
  },
  {
    code: 'analytics.ceo.read',
    resource: 'analytics',
    action: 'read',
    description: 'View CEO Command Center executive analytics',
    isDelegatable: false,
  },
  {
    code: 'target.read.own',
    resource: 'target',
    action: 'read.own',
    description: 'Read own sales targets and progress',
    isDelegatable: false,
  },
  {
    code: 'target.read.team',
    resource: 'target',
    action: 'read.team',
    description: 'Read team sales targets and progress',
    isDelegatable: false,
  },
  {
    code: 'target.manage',
    resource: 'target',
    action: 'manage',
    description: 'Create or update sales targets for team members',
    isDelegatable: false,
  },

  // 🚀 CRM Phase 2A 🚀
  {
    code: 'lead.create',
    resource: 'lead',
    action: 'create',
    description: 'Create lead',
    isDelegatable: true,
  },
  {
    code: 'lead.read',
    resource: 'lead',
    action: 'read',
    description: 'Read assigned leads',
    isDelegatable: true,
  },
  {
    code: 'lead.read-all',
    resource: 'lead',
    action: 'read-all',
    description: 'Read all leads',
    isDelegatable: false,
  },
  {
    code: 'lead.update',
    resource: 'lead',
    action: 'update',
    description: 'Update lead',
    isDelegatable: true,
  },
  {
    // Owner decision 2026-12-10: Sales and the Demo team both keep a family's details up to date until handover.
    code: 'lead.work.demo',
    resource: 'lead',
    action: 'work.demo',
    description: 'Work on the details of families whose demos you handle (all demo families with demo.read_all)',
    isDelegatable: false,
  },
  {
    code: 'lead.status.change',
    resource: 'lead',
    action: 'status.change',
    description: 'Change lead status',
    isDelegatable: true,
  },
  {
    code: 'lead.reassign',
    resource: 'lead',
    action: 'reassign',
    description: 'Reassign lead',
    isDelegatable: false,
  },
  {
    code: 'lead.archive',
    resource: 'lead',
    action: 'archive',
    description: 'Archive lead',
    isDelegatable: false,
  },
  {
    code: 'lead.reopen',
    resource: 'lead',
    action: 'reopen',
    description: 'Reopen lead',
    isDelegatable: false,
  },
  {
    code: 'lead.convert',
    resource: 'lead',
    action: 'convert',
    description: 'Convert lead',
    isDelegatable: false,
  },

  {
    code: 'followup.create',
    resource: 'followup',
    action: 'create',
    description: 'Create follow-up',
    isDelegatable: true,
  },
  {
    code: 'followup.read',
    resource: 'followup',
    action: 'read',
    description: 'Read follow-up',
    isDelegatable: true,
  },
  {
    code: 'followup.update',
    resource: 'followup',
    action: 'update',
    description: 'Update follow-up',
    isDelegatable: true,
  },
  {
    code: 'followup.complete',
    resource: 'followup',
    action: 'complete',
    description: 'Complete follow-up',
    isDelegatable: true,
  },
  {
    code: 'followup.reschedule',
    resource: 'followup',
    action: 'reschedule',
    description: 'Reschedule a follow-up (separately controlled from update)',
    isDelegatable: true,
  },
  {
    code: 'followup.delete',
    resource: 'followup',
    action: 'delete',
    description: 'Delete a scheduled or overdue follow-up',
    isDelegatable: true,
  },
  {
    code: 'followup.read-all',
    resource: 'followup',
    action: 'read-all',
    description: 'View all follow-ups team-wide (Sales Head)',
    isDelegatable: false,
  },

  {
    code: 'salesnote.create',
    resource: 'salesnote',
    action: 'create',
    description: 'Create sales note',
    isDelegatable: true,
  },
  {
    code: 'salesnote.read',
    resource: 'salesnote',
    action: 'read',
    description: 'Read sales notes',
    isDelegatable: true,
  },
  {
    code: 'salesnote.update',
    resource: 'salesnote',
    action: 'update',
    description: 'Update sales note',
    isDelegatable: true,
  },
  {
    code: 'salesnote.delete',
    resource: 'salesnote',
    action: 'delete',
    description: 'Delete sales note',
    isDelegatable: true,
  },

  {
    code: 'student.create',
    resource: 'student',
    action: 'create',
    description: 'Create student',
    isDelegatable: true,
  },
  {
    code: 'student.read',
    resource: 'student',
    action: 'read',
    description: 'Read student',
    isDelegatable: true,
  },
  {
    code: 'student.update',
    resource: 'student',
    action: 'update',
    description: 'Update student',
    isDelegatable: true,
  },
  {
    code: 'student.delete',
    resource: 'student',
    action: 'delete',
    description: 'Delete an unused pending student',
    isDelegatable: false,
  },
  {
    code: 'mentoring.handover.retry',
    resource: 'mentoring.handover',
    action: 'retry',
    description: 'Retry the Sales-to-Mentoring handover for an enrolled lead',
    isDelegatable: false,
  },
  {
    code: 'mentoring.student.read-all',
    resource: 'mentoring.student',
    action: 'read-all',
    description: 'View every Mentoring student and activation',
    isDelegatable: false,
  },
  {
    code: 'mentoring.student.read-assigned',
    resource: 'mentoring.student',
    action: 'read-assigned',
    description: 'View Mentoring students assigned to the user (as Mentor or via a task)',
    isDelegatable: false,
  },
  {
    code: 'mentoring.staff.read',
    resource: 'mentoring.staff',
    action: 'read',
    description: 'View Mentoring staff profiles and workload',
    isDelegatable: false,
  },
  {
    code: 'mentoring.staff.manage',
    resource: 'mentoring.staff',
    action: 'manage',
    description: 'Manage Mentor and Demo Counselor profiles and capacity',
    isDelegatable: false,
  },
  {
    code: 'mentoring.allocation.read',
    resource: 'mentoring.allocation',
    action: 'read',
    description: 'View the allocation queue and allocation history',
    isDelegatable: false,
  },
  {
    code: 'mentoring.allocation.manage',
    resource: 'mentoring.allocation',
    action: 'manage',
    description: 'Allocate, reassign and transfer students between Mentors',
    isDelegatable: false,
  },
  {
    code: 'mentoring.allocation.configure',
    resource: 'mentoring.allocation',
    action: 'configure',
    description: 'Configure automatic allocation settings',
    isDelegatable: false,
  },
  {
    code: 'mentoring.task.create',
    resource: 'mentoring.task',
    action: 'create',
    description: 'Create and assign tasks to Demo Counselors',
    isDelegatable: false,
  },
  {
    code: 'mentoring.task.work',
    resource: 'mentoring.task',
    action: 'work',
    description: 'Work on assigned Mentoring tasks and submit them',
    isDelegatable: false,
  },
  {
    code: 'mentoring.task.verify',
    resource: 'mentoring.task',
    action: 'verify',
    description: 'Verify or return submitted Mentoring tasks',
    isDelegatable: false,
  },
  {
    code: 'mentoring.stage.work',
    resource: 'mentoring.stage',
    action: 'work',
    description: 'Work on and update checklists of assigned students',
    isDelegatable: false,
  },
  {
    code: 'mentoring.complaint.handle',
    resource: 'mentoring.complaint',
    action: 'handle',
    description: 'Log, acknowledge, respond to, assign, escalate, resolve and reopen parent complaints',
    isDelegatable: false,
  },
  {
    // Defined here so the catalog and the CEO exclusion agree. No role below holds it: it is granted only after a separate approval.
    code: 'mentoring.template.manage',
    resource: 'mentoring.template',
    action: 'manage',
    description: 'Edit the wording of the Mentoring class message templates',
    isDelegatable: false,
  },
  {
    // Defined here so the catalog and the CEO exclusion agree. No role holds it: it is granted only after a separate approval.
    code: 'mentoring.record.correct',
    resource: 'mentoring.record',
    action: 'correct',
    description: 'Return a Mentoring class, exam or meeting record for correction, or correct it, with a mandatory reason',
    isDelegatable: false,
  },
  {
    code: 'mentoring.stage.verify',
    resource: 'mentoring.stage',
    action: 'verify',
    description: 'Verify and complete activation stages of assigned students',
    isDelegatable: false,
  },
  {
    code: 'mentoring.workflow.pause',
    resource: 'mentoring.workflow',
    action: 'pause',
    description: 'Pause, block and resume a student activation workflow',
    isDelegatable: false,
  },
  {
    code: 'mentoring.exception.authorize',
    resource: 'mentoring.exception',
    action: 'authorize',
    description: 'Authorize exceptions to mandatory checklist items',
    isDelegatable: false,
  },
  {
    code: 'mentoring.approval.final',
    resource: 'mentoring.approval',
    action: 'final',
    description: 'Approve or return final Phase 1 activation',
    isDelegatable: false,
  },
  {
    code: 'mentoring.activation.cancel',
    resource: 'mentoring.activation',
    action: 'cancel',
    description: 'Cancel a Mentoring activation',
    isDelegatable: false,
  },
  {
    code: 'mentoring.audit.read',
    resource: 'mentoring.audit',
    action: 'read',
    description: 'View Mentoring department audit history',
    isDelegatable: false,
  },

  {
    code: 'requirement.create',
    resource: 'requirement',
    action: 'create',
    description: 'Create requirement',
    isDelegatable: true,
  },
  {
    code: 'requirement.read',
    resource: 'requirement',
    action: 'read',
    description: 'Read requirement',
    isDelegatable: true,
  },
  {
    code: 'requirement.update',
    resource: 'requirement',
    action: 'update',
    description: 'Update requirement',
    isDelegatable: true,
  },
  {
    code: 'requirement.delete',
    resource: 'requirement',
    action: 'delete',
    description: 'Delete a requirement that has no demos',
    isDelegatable: true,
  },

  {
    code: 'demo.create',
    resource: 'demo',
    action: 'create',
    description: 'Create demo',
    isDelegatable: true,
  },
  {
    code: 'demo.update',
    resource: 'demo',
    action: 'update',
    description: 'Update demo',
    isDelegatable: true,
  },

  {
    code: 'sales-routing.read',
    resource: 'sales-routing',
    action: 'read',
    description: 'Read sales routing',
    isDelegatable: false,
  },
  {
    code: 'sales-routing.manage',
    resource: 'sales-routing',
    action: 'manage',
    description: 'Manage sales routing',
    isDelegatable: false,
  },
];

// =============================================================================
// ROLE–PERMISSION ASSIGNMENTS (Phase 0–1)
//
// CO_FOUNDER: read/view only — matches its read-only requirement.
// CEO: all permissions.
// Others: as per Revision 3.1 RBAC matrix.
//
// HR Assistant has NO seeded permissions — all duties are individually delegated
// at runtime by HR Manager via the UserPermission mechanism.
// =============================================================================

// Pay Slab codes are granted to HR_MANAGER and HR_EXECUTIVE only (owner decision 2026-11-24): not to the CEO
// or Co-Founder through the automatic "all" and "read-only" rules below.
const HR_ONLY_PAY_SLAB_CODES: ReadonlySet<string> = new Set([
  'tutor_hr.pay_slab.read',
  'tutor_hr.pay_slab.create',
  'tutor_hr.pay_slab.assign',
  'tutor_hr.tutor_salary.view',
]);

const ALL_PERMISSION_CODES = PERMISSIONS.filter((p) => !HR_ONLY_PAY_SLAB_CODES.has(p.code)).map((p) => p.code);

// Mentoring operations the CEO must NOT receive automatically (CEO has company-wide visibility, not operational
// rights). mentoring.handover.retry is deliberately here: it creates handovers, so it stays with the Sales Head only.
const MENTORING_OPERATIONAL_CODES = new Set([
  'mentoring.handover.retry',
  'mentoring.staff.manage',
  'mentoring.allocation.manage',
  'mentoring.allocation.configure',
  'mentoring.task.create',
  'mentoring.task.work',
  'mentoring.task.verify',
  'mentoring.stage.work',
  'mentoring.stage.verify',
  'mentoring.workflow.pause',
  'mentoring.exception.authorize',
  'mentoring.approval.final',
  'mentoring.activation.cancel',
  'mentoring.complaint.handle',
  // Editing the shared class message templates is an operational right, not company-wide visibility. Not granted to anyone by this file.
  'mentoring.template.manage',
  // The Mentoring Head's returns and corrections. An operational right, not company-wide visibility. Not granted to anyone by this file.
  'mentoring.record.correct',
]);

// Read-only permissions for Co-Founder — all *.read and *.view, no writes
const CO_FOUNDER_PERMISSIONS = PERMISSIONS.filter(
  (p) =>
    !HR_ONLY_PAY_SLAB_CODES.has(p.code) &&
    (['read', 'read-all', 'view'].includes(p.action) ||
      p.code === 'audit.view' ||
      p.code === 'report.view'),
).map((p) => p.code);

const ROLE_PERMISSIONS: Record<string, string[]> = {
  CEO: ALL_PERMISSION_CODES.filter((code) => !MENTORING_OPERATIONAL_CODES.has(code)),

  CO_FOUNDER: CO_FOUNDER_PERMISSIONS,

  OPERATIONS_MANAGER: [
    'finance.expense.submit',
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'employee.read',
    'employee.read-all',
    'audit.view',
    'report.view',
    'demo.read',
    'demo.read_all',
    'demo.manage_operations',
    'demo.approve_exception',
    'performance.read.own',
    'performance.read.team',
    'performance.goal.manage',
    'performance.review.create',
    'performance.review.evaluate',
    'performance.review.acknowledge',
    'performance.pip.manage',
  ],

  HR_MANAGER: [
    // Department Head approves their department's variable pay on payroll (client document Module 8, owner decision 2026-12-22).
    'finance.payroll.variable.approve',
    'finance.payroll.read',
    'finance.payroll.terms',
    'finance.payroll.prepare',
    'finance.advance.request',
    'finance.advance.approve',
    'finance.advance.read',
    'finance.tutor-payment.read',
    'finance.tutor-payment.prepare',
    'attendance.action.own',
    'attendance.read.own',
    'attendance.read.team',
    'attendance.correct',
    'attendance.settings.manage',
    'attendance.unlock.leave',
    'leave.request.own',
    'leave.read.all',
    'leave.manage',
    'user.read',
    'user.create',
    'user.update',
    'user.manage-status',
    'user.reset-password',
    'user.read-all',
    'employee.read',
    'employee.create',
    'employee.update',
    'employee.manage-status',
    'employee.history.read',
    'employee.read-all',
    'department.read',
    'role.read',
    'role.create',
    'role.manage',
    'role.assign',
    'tutor_lead.read',
    'tutor_lead.manage',
    'tutor_lead.create',
    'tutor_lead.update',
    'tutor_lead.stage.update',
    'tutor_lead.approve',
    'tutor_lead.training.read',
    'tutor_lead.training.manage',
    'tutor_training.read',
    'tutor_training.participants',
    'tutor_training.record',
    // HR reschedules repeat training sessions (Tutor Coordinator requirements, section 2).
    'tutor_training.schedule',
    // Backup for the Head of Tutor Management on Ready for Assignment (confirmed).
    'tutor_hr.ready_for_assignment',
    'tutor_hr.tutors.read',
    'tutor_hr.profile.read',
    'tutor_hr.profile.manage',
    'tutor_hr.notes.manage',
    'tutor_hr.settings.manage',
    'tutor_hr.pay_slab.read',
    'tutor_hr.pay_slab.create',
    'tutor_hr.pay_slab.assign',
    'tutor_hr.tutor_salary.view',
    'tutor_hiring.read-all',
    'tutor_hiring.reassign',
    'tutor_hiring.report',
    'tutor_hiring.settings',
    'tutor.profile.read',
    'tutor.profile.manage',
    'tutor.rate.read',
    'tutor.rate.manage',
    'tutor.feedback.read',
    'tutor.record.read', // the full tutor record (owner decision 2026-12-11)
    'compensation.read',
    'compensation.manage',
    'payroll.run.read',
    'payroll.run.manage',
    'payroll.run.finalize',
    'tutor.payable.read',
    'tutor.payable.manage',
    'tutor.payable.finalize',
    'vacancy.read',
    'vacancy.create',
    'vacancy.update',
    'vacancy.manage-status',
    'candidate.read',
    'candidate.manage',
    'candidate.interview.manage',
    'candidate.interview.feedback-read',
    'offer.read',
    'offer.manage',
    'offer.approve',
    'offer.status.manage',
    'onboarding.read',
    'onboarding.manage',
    'onboarding.verify',
    'onboarding.finalize',
    'probation.read',
    'probation.manage',
    'audit.view',
    'performance.read.all',
    'performance.read.team',
    'performance.read.own',
    'performance.cycle.manage',
    'performance.goal.manage',
    'performance.review.create',
    'performance.review.evaluate',
    'performance.review.finalize',
    'performance.review.acknowledge',
    'performance.review.amend',
    'performance.pip.manage',
  ],

  HR_EXECUTIVE: [
    'finance.payroll.read',
    'finance.advance.read',
    'finance.payroll.terms',
    'finance.payroll.prepare',
    'finance.advance.request',
    'finance.tutor-payment.prepare',
    'user.read',
    'user.create',
    'employee.read',
    'employee.create',
    'employee.update',
    'department.read',
    'role.read',
    'vacancy.read',
    'vacancy.create',
    'candidate.read',
    'candidate.manage',
    'candidate.interview.manage',
    'candidate.interview.feedback-read',
    'offer.read',
    'offer.manage',
    'offer.status.manage',
    'onboarding.read',
    'onboarding.manage',
    'onboarding.verify',
    'probation.read',
    'performance.read.all',
    'performance.read.team',
    'performance.read.own',
    'performance.goal.manage',
    'performance.review.create',
    'performance.review.evaluate',
    'performance.review.acknowledge',
    'performance.pip.manage',
    'tutor_lead.read',
    'tutor_lead.manage',
    'tutor_lead.create',
    'tutor_lead.update',
    'tutor_lead.stage.update',
    // tutor_lead.approve: NOT granted — approval requires HR Manager
    'tutor_lead.training.read',
    'tutor_lead.training.manage',
    'tutor_training.read',
    'tutor_training.participants',
    'tutor_training.record',
    // HR reschedules repeat training sessions (Tutor Coordinator requirements, section 2).
    'tutor_training.schedule',
    'tutor_hr.tutors.read',
    'tutor_hr.profile.read',
    'tutor_hr.profile.manage',
    'tutor_hr.notes.manage',
    'tutor_hr.settings.manage',
    'tutor_hr.pay_slab.read',
    'tutor_hr.pay_slab.create',
    'tutor_hr.pay_slab.assign',
    'tutor_hr.tutor_salary.view',
    'tutor.profile.read',
    'tutor.profile.manage',
    // tutor.rate.read: NOT granted to HR Executive per Revision 3.1
    'tutor.feedback.read',
    'tutor.record.read', // the full tutor record (owner decision 2026-12-11)
  ],

  // HR_ASSISTANT: intentionally empty — duties delegated at runtime via UserPermission
  HR_ASSISTANT: [],

  MENTORING_HEAD: [
    // Department Head approves their department's variable pay on payroll (client document Module 8, owner decision 2026-12-22).
    'finance.payroll.variable.approve',
    'attendance.action.own',
    'attendance.read.own',
    'employee.read',
    'department.read',
    'mentoring.student.read-all',
    'mentoring.staff.read',
    'mentoring.staff.manage',
    'mentoring.allocation.read',
    'mentoring.allocation.manage',
    'mentoring.allocation.configure',
    'mentoring.task.create',
    'mentoring.task.verify',
    'mentoring.workflow.pause',
    'mentoring.exception.authorize',
    'mentoring.approval.final',
    'mentoring.activation.cancel',
    'mentoring.complaint.handle',
    'mentoring.audit.read',
    'tutor.record.read', // the full tutor record (owner decision 2026-12-11)
  ],

  DEMO_COUNSELOR: [
    'attendance.action.own',
    'attendance.read.own',
    'department.read',
    'mentoring.student.read-assigned',
    'mentoring.task.work',
  ],

  // Department head for Tutor Management. No tutor_lead.approve (Tutors phase is deferred)
  // and no tutor_hr.settings.manage (slab administration stays with HR).
  TUTOR_HEAD: [
    'tutor_lead.read',
    'tutor_lead.manage',
    'tutor_lead.create',
    'tutor_lead.update',
    'tutor_lead.stage.update',
    'tutor_lead.training.read',
    'tutor_hiring.read-all',
    'tutor_hiring.reassign',
    'tutor_hiring.report',
    'tutor_hiring.settings',
    // Confirmed: only the Head of Tutor Management may override the demo conductor.
    'tutor_hiring.override',
    // Training: the Head schedules sessions and is the only one who corrects recorded attendance.
    // Adding participants stays with HR Staff (HR Manager / HR Executive).
    'tutor_training.read',
    'tutor_training.schedule',
    'tutor_training.record',
    'tutor_training.override',
    // Final verification (Ready for Assignment) and the Tutors list.
    'tutor_hr.ready_for_assignment',
    'tutor_hr.tutors.read',
    'tutor_hr.profile.read', // view only: no HR Internal Notes, no History & Status
    'tutor.record.read', // the full tutor record (owner decision 2026-12-11)
    'tutor_coordination.read',
    'tutor_coordination.observe',
    'tutor_coordination.manage',
    'employee.read',
    'department.read',
    'attendance.action.own',
    'attendance.read.own',
  ],

  // Assigned tutors only (enforced in the service). Training: read-only sessions, and records
  // attendance only for sessions they conduct. No profile, HR notes, bank details or exports.
  TUTOR_COORDINATOR: [
    'tutor_coordination.read',
    'tutor_coordination.observe',
    'tutor_training.read',
    'tutor_training.record',
    'attendance.action.own',
    'attendance.read.own',
  ],

  MENTOR: [
    'mentoring.student.read-assigned',
    'mentoring.task.create',
    'mentoring.task.verify',
    'mentoring.stage.work',
    'mentoring.stage.verify',
    'mentoring.workflow.pause',
    'mentoring.complaint.handle',
    'finance.receivable.work',
    // Own students' payments and hours, and their hour alerts (client document Module 5).
    'finance.student-account.read.own',
    // Own students only, checked in QuotationService and BillService (owner decision 2026-12-15):
    // quotations from the 2nd month on, and the monthly tuition bill (never a registration fee).
    'quotation.read',
    'quotation.create',
    'finance.bill.create.academics',
    'employee.read', // scoped to Tutor-role employees at service layer
    'department.read',
    'tutor.profile.read', // scoped: no rate, no recruitment details
    'tutor.feedback.read',
    'tutor.feedback.create',
    'tutor.record.read', // every tutor's full record (owner decision 2026-12-11)
    'attendance.student.read',
    'attendance.tutor.read',
    'attendance.tutor.verify',
    'attendance.tutor.correct',
    'performance.read.own',
    'performance.review.acknowledge',
  ],

  DEMO_HEAD: [
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'employee.read',
    'department.read',
    'tutor.profile.read',
    'tutor.feedback.read',
    'demo.meeting_link.manage', // saved meeting links (owner decision 2026-12-11)
    'demo.read',
    'demo.read_all',
    'demo.manage_all',
    'demo.assign_tutor',
    'demo.reschedule',
    'demo.cancel',
    'demo.reports.company',
    'demo.reports.operational',
    // Family details of demo leads, until handover (owner decision 2026-12-10).
    'lead.work.demo',
    'lead.read',
    'lead.update',
    'student.read',
    'student.create',
    'student.update',
    'requirement.read',
    'requirement.create',
    'requirement.update',
    'performance.read.own',
    'performance.read.team',
    'performance.goal.manage',
    'performance.review.create',
    'performance.review.evaluate',
    'performance.review.acknowledge',
    'performance.pip.manage',
  ],

  DEMO_ADMIN: [
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'employee.read',
    'department.read',
    'tutor.profile.read',
    'tutor.feedback.read',
    'demo.read',
    'demo.read_all',
    'demo.manage_operations',
    'demo.assign_tutor',
    'demo.reschedule',
    'demo.cancel',
    'demo.reports.operational',
    // Family details of demo leads, until handover (owner decision 2026-12-10).
    'lead.work.demo',
    'lead.read',
    'lead.update',
    'student.read',
    'student.create',
    'student.update',
    'requirement.read',
    'requirement.create',
    'requirement.update',
    'performance.read.own',
    'performance.review.acknowledge',
  ],

  DEMO_COORDINATOR: [
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'demo.read',
    'demo.read_assigned',
    'demo.coordinate',
    'demo.assign_tutor',
    'demo.reschedule',
    'demo.complete',
    'demo.mark_exceptions',
    'employee.read', // scoped to Tutor-role employees at service layer
    'department.read',
    'tutor.profile.read', // scoped: no rate, no recruitment details
    'tutor.feedback.read',
    'tutor.feedback.create',
    // Family details of the leads whose demos they coordinate, until handover (owner decision 2026-12-10).
    'lead.work.demo',
    'lead.read',
    'lead.update',
    'student.read',
    'student.create',
    'student.update',
    'requirement.read',
    'requirement.create',
    'requirement.update',
    'performance.read.own',
    'performance.review.acknowledge',
  ],

  // TUTOR: self-service only — all access is scoped to their own profile at service layer
  TUTOR: [
    'demo.read_assigned',
    'demo.complete',
    'department.read',
    'tutor.self.update',
    'tutor.profile.read', // own profile only — service layer enforces ownership
    'tutor.portal.read', // own classes and records only: the portal never takes a tutor id
    'attendance.student.read',
    'attendance.student.mark',
    'attendance.tutor.read',
    'attendance.tutor.mark',
    'performance.read.own',
    'performance.review.acknowledge',
  ],

  // The following roles will receive domain-specific permissions in later phases.
  // Seeded with minimal read access for now.
  ACADEMIC_HEAD: [
    // Department Head approves their department's variable pay on payroll (client document Module 8, owner decision 2026-12-22).
    'finance.payroll.variable.approve',
    'finance.receivable.work',
    'finance.receivable.assign',
    'finance.receivable.unbilled',
    'finance.student-account.read',
    'finance.hours-exception.create',
    'finance.hours-alert.receive',
    'finance.hours-alert.run',
    'finance.bill.create.academics',
    'finance.bill.read.academics',
    'finance.bill.update',
    'finance.bill.cancel',
    'finance.submission.create',
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'employee.read',
    'department.read',
    'tutor.profile.read',
    'tutor.feedback.read',
    'demo.read',
    'demo.read_all',
    'demo.approve_exception',
    'performance.read.own',
    'performance.read.team',
    'performance.goal.manage',
    'performance.review.create',
    'performance.review.evaluate',
    'performance.review.acknowledge',
    'performance.pip.manage',
  ],
  MARKETING_HEAD: [
    // Department Head approves their department's variable pay on payroll (client document Module 8, owner decision 2026-12-22).
    'finance.payroll.variable.approve',
    'finance.expense.submit',
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'employee.read',
    'department.read',
    'performance.read.own',
    'performance.read.team',
    'performance.goal.manage',
    'performance.review.create',
    'performance.review.evaluate',
    'performance.review.acknowledge',
    'performance.pip.manage',
  ],
  PERFORMANCE_MARKETER: [
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'department.read',
    'performance.read.own',
    'performance.review.acknowledge',
  ],
  DESIGNER: [
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'department.read',
    'performance.read.own',
    'performance.review.acknowledge',
  ],
  SALES_HEAD: [
    // Department Head approves their department's variable pay on payroll (client document Module 8, owner decision 2026-12-22).
    'finance.payroll.variable.approve',
    'finance.receivable.work',
    'finance.receivable.assign',
    'finance.receivable.unbilled',
    'finance.bill.create.sales',
    'finance.bill.read.sales',
    'finance.bill.update',
    'finance.bill.cancel',
    'finance.submission.create',
    'pricing.manage',
    'mentoring.handover.retry',
    'quotation.create',
    'quotation.read',
    'quotation.update',
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'attendance.read.team',
    'demo.book',
    'demo.read_own',
    'demo.manage_team','roundrobin.read', 'roundrobin.manage',
    'roundrobin.history.read.all',
    'roundrobin.history.read.team',
    'roundrobin.history.read.own',
    'target.read.own',
    'target.read.team',
    'target.manage',
    'employee.read',
    'department.read',
    'lead.create',
    'lead.read',
    'lead.read-all',
    'lead.update',
    'lead.status.change',
    'lead.reassign',
    'lead.archive',
    'lead.reopen',
    'lead.convert',
    'followup.create',
    'followup.read',
    'followup.read-all',
    'followup.update',
    'followup.complete',
    'followup.reschedule',
    'followup.delete',
    'salesnote.create',
    'salesnote.read',
    'salesnote.update',
    'salesnote.delete',
    'student.create',
    'student.read',
    'student.update',
    'student.delete',
    'requirement.create',
    'requirement.read',
    'requirement.update',
    'requirement.delete',
    'demo.create',
    'demo.read',
    'demo.update',
    'sales-routing.read',
    'sales-routing.manage',
    'performance.read.own',
    'performance.read.team',
    'performance.goal.manage',
    'performance.review.create',
    'performance.review.evaluate',
    'performance.review.acknowledge',
    'performance.pip.manage',
  ],
  SALES_COUNSELLOR: [
    'finance.receivable.work',
    'finance.bill.create.sales',
    'finance.bill.update',
    'finance.submission.create',
    'quotation.create',
    'quotation.read',
    'quotation.update',
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',

    'demo.book',
    'demo.read_own',
    'demo.cancel_own',
    'demo.reschedule_own',
    'target.read.own',
    'department.read',
    'lead.create',
    'lead.read',
    'lead.update',
    'lead.status.change',
    'followup.create',
    'followup.read',
    'followup.update',
    'followup.complete',
    'followup.reschedule',
    'salesnote.create',
    'salesnote.read',
    'salesnote.update',
    'salesnote.delete',
    'student.create',
    'student.read',
    'student.update',
    'requirement.create',
    'requirement.read',
    'requirement.update',
    'requirement.delete',
    'demo.create',
    'demo.read',
    'demo.update',
    'performance.read.own',
    'performance.review.acknowledge',
  ],
  // Finance Head = oversight only (owner decision 2026-12-22): sees everything in Finance, gives the final approvals and
  // decides which Finance permissions each Finance Manager and Executive has. Day-to-day entry (verify, record, pay,
  // post, prepare, match, accept) stays with the Manager and Executives, so the Head only ever checks other people's work.
  FINANCE_HEAD: [
    // Department Head approves their department's variable pay on payroll (client document Module 8, owner decision 2026-12-22).
    'finance.payroll.variable.approve',
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'employee.read',
    'department.read',
    'performance.read.own',
    'performance.read.team',
    'performance.review.acknowledge',
    // See everything
    'finance.dashboard.read',
    'finance.report.read',
    'finance.account.read',
    'finance.bill.read.all',
    'finance.submission.read',
    'finance.collection.read',
    'finance.receivable.read',
    'finance.student-account.read',
    'finance.expense.read',
    'finance.refund.read',
    'finance.tutor-payment.read',
    'finance.payroll.read',
    'finance.advance.read',
    'finance.borrowing.read',
    'quotation.finance.read',
    'payroll.run.read',
    'tutor.payable.read',
    // Final approvals
    'finance.account.close',
    'finance.ledger.reverse',
    'finance.reconciliation.approve',
    'finance.transfer.approve',
    'finance.refund.decide',
    'finance.collection.reverse',
    'finance.exchange-rate.manage',
    'finance.bill.cancel',
    // The Finance team's permissions
    'finance.team.permissions.manage',
  ],
  FINANCE_MANAGER: [
    'quotation.finance.read',
    'quotation.finance.accept',
    'finance.payroll.read',
    'finance.payroll.prepare',
    'finance.payroll.finalize',
    'finance.advance.pay',
    'finance.advance.read',
    'finance.tutor-payment.read',
    'finance.tutor-payment.prepare',
    'finance.tutor-payment.review',
    'finance.expense.create',
    'finance.expense.read',
    'finance.expense.verify',
    'finance.expense.approve',
    'finance.expense.pay',
    'finance.expense.cancel',
    'finance.expense.reverse-payment',
    'finance.refund.read',
    'finance.refund.request',
    'finance.refund.decide',
    'finance.receivable.read',
    'finance.receivable.assign',
    'finance.receivable.unbilled',
    'finance.student-account.read',
    'finance.hours-alert.receive',
    'finance.hours-alert.run',
    'finance.bill.read.all',
    'finance.bill.cancel',
    'finance.invoice.create',
    'finance.invoice.read',
    'finance.invoice.issue',
    'finance.invoice.void',
    'finance.payment.create',
    'finance.payment.read',
    'finance.payment.reverse',
    'finance.refund.request',
    'finance.refund.approve',
    'finance.refund.execute',
    'finance.refund.read',
    'finance.receipt.read',
    'finance.report.read',
    'payroll.run.read',
    'payroll.run.manage',
    'payroll.run.finalize',
    'payroll.payment.manage',
    'tutor.payable.read',
    'tutor.payable.manage',
    // tutor.payable.finalize is HR Manager only (owner decision 2026-12-14).
    'performance.read.own',
    'performance.read.team',
    'performance.review.acknowledge',
    'finance.dashboard.read',
    'finance.account.read',
    'finance.account.manage',
    'finance.account.close',
    'finance.ledger.post',
    'finance.ledger.reverse',
    'finance.transfer.create',
    'finance.transfer.approve',
    'finance.exchange-rate.manage',
    'finance.reconciliation.manage',
    'finance.reconciliation.approve',
    'finance.submission.read',
    'finance.submission.verify',
    'finance.collection.read',
    'finance.collection.reverse',
    'finance.borrowing.read',
    'finance.borrowing.manage',
  ],
  FINANCE_EXECUTIVE: [
    'quotation.finance.read',
    'quotation.finance.accept',
    'finance.payroll.read',
    'finance.payroll.prepare',
    'finance.advance.pay',
    'finance.advance.read',
    'finance.borrowing.read',
    'finance.borrowing.manage',
    'finance.tutor-payment.read',
    'finance.tutor-payment.prepare',
    'finance.tutor-payment.review',
    'finance.expense.create',
    'finance.expense.read',
    // Expenses are verified by the Finance Manager (or CEO), not the Executive (owner, 2026-12-10).
    'finance.expense.pay',
    'finance.refund.read',
    'finance.refund.request',
    'finance.receivable.read',
    'finance.receivable.assign',
    'finance.receivable.unbilled',
    'finance.student-account.read',
    'finance.hours-alert.receive',
    'finance.bill.read.all',
    'attendance.action.own',
    'attendance.read.own',
    'leave.request.own',
    'finance.invoice.create',
    'finance.invoice.read',
    'finance.invoice.issue',
    'finance.payment.create',
    'finance.payment.read',
    'finance.refund.request',
    'finance.refund.read',
    'finance.receipt.read',
    'performance.read.own',
    'performance.review.acknowledge',
    'finance.dashboard.read',
    'finance.account.read',
    'finance.account.manage',
    'finance.ledger.post',
    'finance.transfer.create',
    'finance.reconciliation.manage',
    'finance.submission.read',
    'finance.submission.verify',
    'finance.collection.read',
  ],
};

// =============================================================================
// ID SEQUENCES
// =============================================================================
// Definitions live in src/common/id-generator/sequence-definitions.ts so tests
// can check runtime keys without opening a database connection.

// =============================================================================
// REFERENCE DATA — Subject, Grade, Curriculum
//
// These are initial/starter entries. Administrators can add, update, and deactivate
// entries at runtime via the reference data management UI (reference.manage permission).
// This seed should not be the only source — it seeds enough to be usable on day one.
// =============================================================================

const SUBJECTS = [
  { code: 'ARABIC', name: 'Arabic' },
  { code: 'ENGLISH', name: 'English' },
  { code: 'MATH', name: 'Mathematics' },
  { code: 'SCIENCE', name: 'Science' },
  { code: 'PHYSICS', name: 'Physics' },
  { code: 'CHEMISTRY', name: 'Chemistry' },
  { code: 'BIOLOGY', name: 'Biology' },
  { code: 'HISTORY', name: 'History' },
  { code: 'GEOGRAPHY', name: 'Geography' },
  { code: 'ISLAMIYAT', name: 'Islamiyat' },
  { code: 'FRENCH', name: 'French' },
  { code: 'ACCOUNTING', name: 'Accounting' },
  { code: 'ECONOMICS', name: 'Economics' },
  { code: 'COMPUTER', name: 'Computer Science' },
  { code: 'ART', name: 'Art & Design' },
];

const GRADES: Array<{ code: string; name: string; sortOrder: number }> = [
  { code: 'KG', name: 'Kindergarten', sortOrder: 1 },
  { code: 'GRADE_1', name: 'Grade 1', sortOrder: 2 },
  { code: 'GRADE_2', name: 'Grade 2', sortOrder: 3 },
  { code: 'GRADE_3', name: 'Grade 3', sortOrder: 4 },
  { code: 'GRADE_4', name: 'Grade 4', sortOrder: 5 },
  { code: 'GRADE_5', name: 'Grade 5', sortOrder: 6 },
  { code: 'GRADE_6', name: 'Grade 6', sortOrder: 7 },
  { code: 'GRADE_7', name: 'Grade 7', sortOrder: 8 },
  { code: 'GRADE_8', name: 'Grade 8', sortOrder: 9 },
  { code: 'GRADE_9', name: 'Grade 9', sortOrder: 10 },
  { code: 'GRADE_10', name: 'Grade 10', sortOrder: 11 },
  { code: 'GRADE_11', name: 'Grade 11', sortOrder: 12 },
  { code: 'GRADE_12', name: 'Grade 12', sortOrder: 13 },
  { code: 'O_LEVEL', name: 'O Level', sortOrder: 14 },
  { code: 'A_LEVEL', name: 'A Level', sortOrder: 15 },
  { code: 'IB_MYP', name: 'IB MYP', sortOrder: 16 },
  { code: 'IB_DP', name: 'IB Diploma', sortOrder: 17 },
];

const CURRICULA = [
  { code: 'CBSE', name: 'CBSE' },
  { code: 'IGCSE', name: 'Cambridge IGCSE' },
  { code: 'A_LEVEL', name: 'Cambridge A Level' },
  { code: 'IB', name: 'International Baccalaureate (IB)' },
  { code: 'MINISTRY', name: 'UAE Ministry Curriculum' },
  { code: 'AMERICAN', name: 'American Curriculum' },
];

// =============================================================================
// SEED FUNCTIONS
// =============================================================================

async function seedDepartments() {
  console.log('  Seeding departments...');
  for (const dept of DEPARTMENTS) {
    await prisma.department.upsert({
      where: { code: dept.code },
      update: { name: dept.name },
      create: dept,
    });
  }
}

async function seedRoles() {
  console.log('  Seeding roles...');
  for (const role of ROLES) {
    await prisma.role.upsert({
      where: { code: role.code },
      update: preservedCatalogUpdate(),
      create: {
        code: role.code,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        isProtected: role.isProtected,
        isCustom: role.isCustom,
      },
    });
  }
}

async function seedPermissions() {
  console.log('  Seeding permissions...');
  for (const perm of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: perm.code },
      update: preservedCatalogUpdate(),
      create: {
        code: perm.code,
        resource: perm.resource,
        action: perm.action,
        description: perm.description,
        isDelegatable: perm.isDelegatable,
      },
    });
  }
}

async function seedRolePermissions() {
  console.log('  Seeding role–permission assignments...');
  const existingUserCount = await prisma.user.count();
  const action = planRolePermissionSeed({
    existingUserCount,
    reconcileRequested: reconcileRolePermissionsRequested(
      process.env.SEED_RECONCILE_ROLE_PERMISSIONS,
    ),
  });
  if (action === 'leave-unchanged') {
    console.log(
      '    Users already exist. Role-permission links were left unchanged, including any sensitive HR grants an administrator removed. Set SEED_RECONCILE_ROLE_PERMISSIONS=true to insert missing catalog links. Existing links are not deleted.',
    );
    return;
  }
  console.log(
    existingUserCount === 0
      ? '    User table is empty. Inserting missing role-permission links. Existing links are not deleted.'
      : '    SEED_RECONCILE_ROLE_PERMISSIONS=true. Inserting missing catalog links only. Existing links are not deleted.',
  );
  for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSIONS)) {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
    for (const permCode of permCodes) {
      const perm = await prisma.permission.findUniqueOrThrow({ where: { code: permCode } });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: preservedCatalogUpdate(),
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
  }
}

/** Hiring defaults the mother tongue to Malayalam (confirmed), so that entry must exist. */
async function seedMotherTongues() {
  console.log('  Seeding mother tongue default...');
  const existing = await prisma.motherTongue.findFirst({ where: { name: { equals: 'Malayalam', mode: 'insensitive' } } });
  if (!existing) await prisma.motherTongue.create({ data: { name: 'Malayalam' } });
}

async function seedSequences() {
  console.log('  Seeding ID sequences...');
  for (const seq of SEQUENCE_DEFINITIONS) {
    await prisma.sequence.upsert(sequenceUpsertArgs(seq));
  }
}

async function seedReferenceData() {
  console.log('  Seeding reference data (subjects, grades, curricula)...');

  for (const subject of SUBJECTS) {
    await prisma.subject.upsert({
      where: { code: subject.code },
      update: { name: subject.name },
      create: { code: subject.code, name: subject.name, isActive: true },
    });
  }

  for (const grade of GRADES) {
    await prisma.grade.upsert({
      where: { code: grade.code },
      update: { name: grade.name, sortOrder: grade.sortOrder },
      create: { code: grade.code, name: grade.name, sortOrder: grade.sortOrder, isActive: true },
    });
  }

  for (const curriculum of CURRICULA) {
    await prisma.curriculum.upsert({
      where: { code: curriculum.code },
      update: { name: curriculum.name },
      create: { code: curriculum.code, name: curriculum.name, isActive: true },
    });
  }
}

async function seedAdminUser() {
  console.log('  Seeding initial CEO admin...');

  const existingUserCount = await prisma.user.count();
  if (!shouldCreateInitialCeoAdmin(existingUserCount)) {
    console.log(
      '    Users already exist — CEO admin and HR logins were not created. Provision those accounts separately.',
    );
    return;
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@elscore.internal';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!';

  if (adminPassword === 'ChangeMe123!' && process.env.NODE_ENV === 'production') {
    throw new Error(
      'SEED_ADMIN_PASSWORD must be set to a strong password in production. ' +
        'Set the environment variable before running the seed.',
    );
  }

  const passwordHash = await argon2.hash(adminPassword, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });

  const adminDept = await prisma.department.findUniqueOrThrow({ where: { code: 'ADMIN' } });
  const ceoRole = await prisma.role.findUniqueOrThrow({ where: { code: 'CEO' } });

  const user = await prisma.user.create({
    data: {
      email: adminEmail,
      passwordHash,
      status: UserStatus.ACTIVE,
      mustChangePassword: false, // admin sets their own password via seed env var
      userRoles: {
        create: { roleId: ceoRole.id },
      },
    },
  });

  // Generate EMP-#### business ID
  const seq = await prisma.sequence.update({
    where: { entityType: 'EMP' },
    data: { nextNumber: { increment: 1 } },
  });
  const businessId = `EMP-${String(seq.nextNumber - 1).padStart(4, '0')}`;

  await prisma.employee.create({
    data: {
      businessId,
      userId: user.id,
      departmentId: adminDept.id,
      employmentStatus: EmploymentStatus.ACTIVE,
      firstName: 'System',
      lastName: 'Admin',
    },
  });

  console.log(`    Admin user created: ${adminEmail} — Employee ID: ${businessId}`);
  console.log('    ⚠️  Change the admin password immediately after first login.');
}

// =============================================================================
// MAIN
// =============================================================================

async function main() {
  console.log('🌱 Starting EL SCORE OS Phase 1 database seed...');
  await seedDepartments();
  await seedRoles();
  await seedPermissions();
  await seedRolePermissions();
  await seedSequences();
  await seedReferenceData();
  await seedMotherTongues();
  await seedAdminUser();
  await seedSystemUser();
  console.log('✅ Seed complete.');
}

if (require.main === module) {
  main()
    .catch((e) => {
      console.error('❌ Seed failed:', e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}

async function seedSystemUser() {
  console.log('  Ensuring system audit actor...');
  const existing = await prisma.user.findUnique({
    where: { email: SYSTEM_ACTOR_EMAIL },
  });
  if (existing) {
    console.log(
      '    System actor already present. Password, roles, and employee row were not changed.',
    );
    return;
  }

  const adminDept = await prisma.department.findUniqueOrThrow({ where: { code: 'ADMIN' } });
  await prisma.user.create({
    data: systemActorCreateData(adminDept.id),
  });
  console.log(
    '    System actor created with no CEO or HR role. It is not a login.',
  );
}


// Exported (read-only data) so specs can check the manual grant script against the seed mapping.
export { ROLES, PERMISSIONS, ROLE_PERMISSIONS };
