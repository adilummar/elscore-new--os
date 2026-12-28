# One demo per subject

Status: planned 2026-12-10. Branch `feature/demo-per-subject` (from the staging line).

## The need

A lead (family) can have several students, and each student can want several subjects.
Example: 3 children wanting 2, 3 and 2 subjects need 7 demos, one per child and subject.

## How it works today (checked in code, 2026-12-10)

- Lead -> many Students -> many Requirements (one per subject). This part is fine.
- A `DemoBooking` is for one student, on one day, with one `DemoSession` per subject.
- Booking is only allowed while the lead is `INTERESTED`. Booking the first child moves the
  lead to `DEMO_BOOKED`, so the other children of the same family cannot be booked.
- Preparation, tutor assignment gate, meeting link, parent confirmation, completion, no-show,
  reschedule, cancel and feedback all act on the whole booking, not per subject.
- Nothing stops the same student and subject being booked twice.
- The first completed booking moves the lead to `DEMO_COMPLETED`, even if other children
  still have demos to come.

## Owner decisions (2026-12-10)

1. Two children wanting the same subject at the same time are **two separate demos**.
2. The coordinator is assigned as now (round-robin); one person can handle all of a family's
   demos. Keep the current assignment and reassignment flow.
3. The lead becomes **Demo completed only after all of its demos are finished**.
4. Feedback: leave as it is for now.

## The design

**One subject = one booking.** Each subject demo is its own `DemoBooking` with exactly one
`DemoSession`. Everything that is already per booking (preparation, tutor, link, parent
confirmation, complete, no-show, reschedule, cancel, feedback, coordinator) becomes per
subject with no new tables.

### Stage 1: backend rules

- Booking is allowed while the lead is `INTERESTED`, `DEMO_BOOKED` or `DEMO_COMPLETED`.
- Booking several subjects in one request creates one booking per subject, each with its own
  date and time, all in one transaction (all or nothing).
- One open demo per student and subject: a new booking for a requirement that already has a
  scheduled, assigned or in-progress demo is refused. After a completed, no-show or cancelled
  demo, the subject can be booked again.
- Coordinator: if the family already has an open demo, the new one goes to the same
  coordinator; otherwise round-robin as today. Reassigning stays as it is.
- Lead status:
  - first booking: `INTERESTED` -> `DEMO_BOOKED` (as today);
  - a new booking on a `DEMO_COMPLETED` lead moves it back to `DEMO_BOOKED`;
  - the lead moves to `DEMO_COMPLETED` only when none of its demos is still open and at least
    one was completed;
  - `NEGOTIATION`, `ENROLLED` and `PAID` are never moved back (as today).
  - if every demo was cancelled or missed, `DEMO_BOOKED` goes back to `INTERESTED`, and closed leads
    (`LOST`, `NOT_INTERESTED`, `JUNK`) are never moved by a demo (owner decision 2026-12-28).
- Existing bookings that already hold several subjects keep working as they are.

### Stage 2: booking screen (done)

- The Book Demo button shows at every open stage, Negotiation included (owner decision 2026-12-28;
  before that only while Interested, Demo booked or Demo completed).
- In the dialog, pick a child and add one row per subject. Each row can have its own date;
  empty uses the main demo date. Each row becomes its own demo.
- One child per booking: open the dialog again for the next child. (Booking several children
  in one dialog was left out to keep it simple; the API books one student per request.)
- Clear messages: duplicate subject, overlapping times on the same day, already open demo
  (from the API).

### Stage 3: lead page and lists

- Lead page: a child x subject grid with each demo's status.
- Demo lists, dashboards and counts show subject demos (each booking is one subject).

## Sales and the Demo team share the family's details until handover (done)

Owner decision 2026-12-10: everything from Sales to the handover to Mentoring can be edited by
both Sales and the Demo team, by anyone working on the lead.

- New permission `lead.work.demo` for Demo Head, Demo Admin and Demo Coordinator, with
  `lead.read/update`, `student.read/create/update` and `requirement.read/create/update`.
  A coordinator works on the families whose demos they coordinate; Demo Head and Admin
  (`demo.read_all`) on every family with a demo. No student or requirement delete.
- The Demo team's lead view leaves out invoices, sales notes, follow-ups and marketing, and
  only Sales changes the lead source. Their home page and sidebar stay demo-first.
- A completed demo's report (feedback, roadmap, academic plan) can be corrected without
  completing it again: `PATCH /demos/:id/report`, by the lead owner, `lead.read-all`, the
  demo's coordinator, or Demo Head/Admin. The "Edit report" button is on the demo page.
- After the student is handed over to Mentoring, all of it is locked. One exception since 2026-12-28:
  Sales (not the Demo team) may add a subject. The Mentor is told, the Mentor's monthly limit applies,
  and the new subject may get an optional demo.
- Every change is audited with who made it (`DEMO_REPORT_EDITED` for reports).
- On staging the new permissions must be inserted, with the owner's go-ahead.

## Database impact

No schema change is expected for stages 1-3. If one is needed (for example a database-level
guard against two open demos for the same subject), it is a separate, reviewed migration run
only with the owner's go-ahead.

## Open items

- Feedback per subject: unchanged for now (decision 4).
- Quotations still need the lead at `DEMO_COMPLETED`, which now means all demos finished.
