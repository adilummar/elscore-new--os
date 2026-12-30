/**
 * BullMQ queue name constants.
 *
 * Add a constant here when a new queue is introduced.
 * Reference this constant everywhere (producers and consumers).
 * Never use string literals for queue names in application code.
 */
export const QUEUES = {
  /**
   * Notifications queue — sends in-app (and future: email/push) notifications.
   * Jobs must be idempotent. Include an idempotency key in the job data.
   */
  NOTIFICATIONS: 'notifications',

  /**
   * Deadline monitor queue — scheduled checks for overdue actions.
   * Examples: overdue follow-ups, missing class updates, renewal reminders.
   */
  DEADLINE_MONITOR: 'deadline-monitor',

  /**
   * Audit projection queue — async side effects from domain events.
   * Kept separate from the audit_events table writes (which are synchronous).
   */
  AUDIT_PROJECTION: 'audit-projection',

  /**
   * Housekeeping queue — scheduled maintenance jobs.
   * Examples: expired refresh token cleanup, stale record pruning.
   * All jobs must be idempotent; safe to re-run if duplicated.
   */
  HOUSEKEEPING: 'housekeeping',

  /**
   * Mentoring queue — the automatic in-app reminders of the Mentoring module (class reminders now; update and exam
   * notices later). Jobs are idempotent: a reminder is keyed by what it is for, so running twice sends once.
   */
  MENTORING: 'mentoring',

  /**
   * Tutor HR queue — Tutor HR scheduled jobs (overdue demo-evaluation scan).
   * Default name only: overridable with TUTOR_HR_QUEUE_NAME. This queue is NOT registered
   * with BullModule; TutorHrQueueService creates its queue and worker at runtime so the
   * name and prefix come from configuration (see config `tutorHr.queue`).
   */
  TUTOR_HR: 'tutor-hr',

  /** Finance scheduled jobs (nightly student hours check), kept apart from housekeeping on the staging line. */
  FINANCE: 'finance',
} as const;

/**
 * An alert waits two seconds, so the change it is about has been saved when it is written. Use this at every
 * registration of the NOTIFICATIONS queue: options given to one registration do not reach another.
 */
export const ALERT_JOB_OPTIONS = {
  delay: 2000,
  attempts: 3,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/**
 * BullMQ job name constants.
 *
 * Each job belongs to a specific queue. Do NOT reuse a job name across queues.
 * Job names are stored in Redis — never change an existing value without a migration plan.
 */
export const JOBS = {
  // ── HOUSEKEEPING queue ────────────────────────────────────────────────────
  /** Daily expired refresh-token cleanup. */
  TOKEN_CLEANUP: 'token-cleanup',
  /** Daily reset of round-robin counsellor states to ACTIVE. */
  ROUND_ROBIN_DAILY_RESET: 'round-robin-daily-reset',
  /** Daily cleanup of distribution history older than 30 days. */
  ROUND_ROBIN_HISTORY_CLEANUP: 'round-robin-history-cleanup',

  // ── MENTORING queue ──────────────────────────────────────────────────────────────────────────────────────────
  /** Every minute: prepare the next days' reminders, withdraw the ones that no longer apply, send the ones that are due. */
  MENTORING_REMINDERS: 'mentoring-reminders',

  // ── DEADLINE_MONITOR queue ────────────────────────────────────────────────
  /** 10-minute reminder for a specific follow-up. jobId = followup-reminder-{fupId}-{time}. */
  FOLLOWUP_REMINDER: 'followup-reminder',
  /** Per-follow-up overdue transition. jobId = followup-overdue-{fupId}-{time}. */
  FOLLOWUP_OVERDUE: 'followup-overdue',
  /** Every five minutes: follow-ups whose own job was missed, then work that has stopped moving. */
  LATE_WORK_SCAN: 'late-work-scan',
  /** Each morning: one summary of late Sales work for the Sales Heads. */
  SALES_DAILY_SUMMARY: 'sales-daily-summary',

  // ── NOTIFICATIONS queue ───────────────────────────────────────────────────
  /** One alert about a demo, written by DemoAlertsService. */
  ALERT_SEND: 'send',
  /** Consolidated Sales Head notification when a Sales employee checks out with incomplete FUPs. */
  FOLLOWUP_CHECKOUT_NOTIFY: 'followup-checkout-notify',

  // ── ATTENDANCE queue (uses HOUSEKEEPING) ──────────────────────────────────
  /** Daily job to automatically check out open sessions at the end of the calendar day. */
  ATTENDANCE_AUTO_CHECKOUT: 'attendance-auto-checkout',

  // ── TUTOR_HR queue (dedicated; see QUEUES.TUTOR_HR) ──────────────────────
  /** Periodic scan escalating overdue Tutor Hiring demo evaluations. Idempotent. */
  TUTOR_EVALUATION_OVERDUE_SCAN: 'tutor-evaluation-overdue-scan',
  // ── FINANCE (dedicated; see QUEUES.FINANCE) ───────────────────────────────────────────
  FINANCE_HOURS_ALERTS: 'finance-hours-alerts',
  /** Hourly: payments waiting too long, the rest of part payments, and paid students to enrol. */
  FINANCE_PAYMENT_ALERTS: 'finance-payment-alerts',
} as const;

export type JobName = (typeof JOBS)[keyof typeof JOBS];
