# From quotation to enrolment

Owner decision, 2026-12-22. This replaces the "payment screenshot shared" tick and the separate Finance Accept step.

## Normal case

1. The parent pays. Sales presses **Parent paid** on the agreed quotation and enters the amount, date, method and a reference or proof. From the second payment on, the student's Mentor does this and also picks the month.
2. The system makes the bill from the quotation, links the two, sends the payment to Finance and notifies the people who can verify. Nobody retypes a price.
3. Finance checks the payment and presses **Verify**. That is the only Finance step.
4. The system records the money, makes the receipt, accepts the quotation, enrols the lead and hands the paid student to Mentoring. The sender and the Mentoring Head are told.

## Other cases

| Case | What happens |
| --- | --- |
| Finance returns it | The sender sees the reason and corrects the payment on the same bill. |
| Finance rejects it | The unpaid bill is cancelled, the head is told, and the quotation can be sent again. |
| Parent changes subjects | Finance returns or rejects it. A returned quotation can be withdrawn. Sales then sends the new quotation. |
| Part payment | The student is enrolled. Sales enters when the rest is due and collects it on the same bill, even after enrolment. Finance sees the balance under Receivables, Part paid, also when it is late or the first part is not verified yet. |
| Parent pays too much | Only the bill amount is recorded. The extra is shown to Finance, who refunds it or uses it for the next bill. |
| No completed demo | The money counts. The student is enrolled automatically when a demo is completed. |
| Brothers and sisters | Only the paid child goes to Mentoring. See "A second child of the same family". |
| Same bank reference on two bills | Finance sees a warning. It is not blocked, because one transfer can cover two children. |
| Same payment twice on one bill | The same bank reference is refused. The same amount or proof asks first, and Finance sees a warning. |
| The student already has a bill for the same thing | The sender is asked first, and ticks a box if this payment is for something else. |
| Payment reversed | The bill is owed again and the student stays enrolled. Sales and the Mentor are told. |

## Rules

- Automatic enrolment needs a verified payment and a completed demo of that student. Sales can also enrol before payment, see "Enrolled before payment". A demo of a brother or sister does not count. A part payment is enough.
- Before enrolment, only one quotation per student can be with Finance or accepted, because each one carries the registration fee.
- After enrolment, a student has one monthly bill per month from a quotation, without a registration fee.
- The sender can never verify their own payment.
- The Mentor's price comes from the latest accepted quotation.
- A student is never removed from Mentoring automatically.

## Reminders (checked every hour)

| When | Who |
| --- | --- |
| A payment waits 24 hours for Finance | Finance Manager |
| A returned payment is not corrected after 24 hours | The sender |
| The same, after 48 hours | Sales Head, or Academic Head for a Mentor's payment |
| The rest of a part payment is due, then every 3 days | Whoever collects it |
| The rest is 7 days late | Sales Head or Academic Head |

The hourly check also enrols any paid student who was missed.

## Enrolled before payment

Owner decision, 2026-12-30. After a completed (or skipped) demo, Sales can enrol a child before any payment.

- **How.** **Enrol before payment** on the child, or Change Status to Enrolled when only one child can be meant. A brother or sister stays with Sales.
- **3 hours.** Classes held count in hours, including classes nobody has verified yet. The class that reaches 3 hours may finish. Then classes pause with the reason "Payment pending", shown to Sales on the child and to Mentoring on the student and the Payments page. The Mentor and the lead's owner are told.
- **Restart.** Classes start again within a few minutes of Finance verifying any payment. The hours already used come off that payment. If the payment is reversed, the limit applies again.
- **First payment.** Sales still sends it, with the registration fee. The Mentor takes over after it is verified.
- This always applies, also while "Stop classes after 3 extra" is off. Students enrolled before this rule are not affected.
- Migration: `20261231090000_enrol_before_payment`.

## A second child of the same family

Owner decision, 2026-12-23. The second child is added to the same lead, with a separate quotation, bill and payment. The lead stays Enrolled for the first child, so the Students tab shows where the new child stands.

- **Demo.** Once the family is enrolled, a demo can be booked only for a child who is not enrolled yet. The lead status does not change.
- **Enrolment.** The new child needs a verified payment and a completed demo of their own. The Sales Head can skip the demo with a reason. This cannot be undone.
- **Registration fee.** It is charged for every child. The Sales Head can remove it when generating the quotation, with a reason, if a brother or sister is enrolled or has a quotation with the fee. The parent does not see the reason.
- Skipping a demo and removing a fee both need `lead.reassign`, which the Sales Head and the CEO have. Migration: `20261223180000_second_child`.

## Classes started without a bill

Owner decision, 2026-12-23. Receivables has a list, **Classes, no bill**, that fills itself: every student who has had a class and has no bill.

- A class counts once the Mentor verified it, or once its time has passed and nobody said it did not happen. Cancelled and not conducted classes do not count.
- Sales is responsible for the first bill. If the student's last bill was made by Mentoring and then cancelled, the Mentor is responsible.
- The estimate uses the quotation's price, or the price list. Without either it says "Price not agreed". It is never added to what is owed.
- Within an hour of the first class, the Finance Manager and Executive, the counsellor, the Mentor and the head of the responsible department are told once.
- The student leaves the list when a bill is made, or when Finance presses **No bill needed** with a reason. That covers only the classes held so far, so a later class brings the student back.
- Everyone with `finance.receivable.read` sees the list. **No bill needed** also needs `finance.receivable.unbilled`. No migration and no new permission.

## Receivables: Billed and Not billed

Owner decision, 2027-01-01. Receivables has two lists. They replace All, Billed, Part paid, Not billed yet and Classes, no bill.

- **Billed**: bills with money still to come. Each shows the hours billed, paid and pending. Hours paid come from the money paid after the registration fee, so a part payment can give part of an hour. A bill without hours shows none.
- **Not billed**: students with no bill, as described above, and students who took more hours than all their bills cover. Hours inside a bill that is not paid stay under Billed, so nothing is counted twice. Classes held but not verified yet count. Amounts added by hand are listed below.
- Finance and the CEO see everyone. A Sales person sees the students whose lead they have, a Mentor their current students, and a department head what their department billed or has to bill. Anything assigned to a person still shows for them.
- For hours over a bill, **No bill needed** needs `finance.hours-exception.create`, the same as on the student's Finance page. No migration and no new permission.

## Releasing it

1. Back up the database.
2. Run migration `20261222130000_quotation_payment_flow`. Quotations that were waiting for Accept go back to the sender, who adds the payment details. Accepted quotations and enrolled students do not change.
3. The seed does not change permissions on a database that already has users, so run:

```sql
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'MENTOR' AND p.code = 'finance.submission.create'
ON CONFLICT DO NOTHING;

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'quotation.finance.accept');
```

Keep the unused `quotation.finance.accept` row in `permissions`: past changes on the Team screen can point to it.

Released to staging on 2026-12-22.

## Sales Head check before Finance (owner decision 2026-12-29)

- A quotation made by Sales starts Unverified (`head_check = PENDING`). "Parent paid" opens only after the Sales Head verifies it. Nobody can download the PDF before that either (owner decision 2026-12-31; `QuotationController.downloadPdf`). The API enforces the Finance part in `QuotationPaymentService.send`.
- Counsellors see their own quotations and the answers under Sales, Quotations (`GET /quotations/mine`).
- The Sales Head (or the CEO, permission `lead.reassign`) can verify, reject with a reason, or edit. An edit by the head is verified at once and keeps the quotation number.
- The counsellor can correct an unverified or rejected quotation; it then waits for the head again. A verified one can only be changed by the head.
- No check: quotations the head makes, Mentoring quotations after enrolment, and quotations made before this rule (`head_check` empty).
- A counsellor cannot make a new-sale bill by hand while the child has only unverified or rejected quotations.
- Migration `20261229090000_quotation_head_check`. No new permissions.

## AED and INR

Owner decision, 2026-12-30.

- Sales picks AED or INR on the quotation. INR has its own hourly rates, registration fee and bank account (IFSC code) in Settings, Pricing. Nothing is converted. Until these are filled in, an INR quotation is refused with the reason.
- The bill, the payment and the account it is paid into keep the currency of the quotation.
- A money target has an AED part, an INR part, or both, for a person and for the team. Each counts only verified payments in its own currency, without the registration fee.
- Migration `20261230100000_rupee_prices_and_targets` adds the columns and gives the rupee payments their target credit back, in rupees.

## The rate agreed with a family

Owner decision, 2027-01-01. Parents asked why a new quotation did not have the rate they got before.

- A new offer needs a length (every month, or this quotation only) and a reason. Both are for staff. The PDF never shows them.
- An every-month offer becomes the agreed rate of that child and subject once the quotation is sent to Finance. The next quotation starts with it, for Sales and for the Mentor.
- Leaving the agreed rate needs a reason and the Sales Head's check, after enrolment too. A Mentor's offer that the family did not have before also goes to the Sales Head.
- The builder shows the agreed rate, the last rate and the offers of brothers and sisters on the same lead. Those of other children are applied only with "Use this rate".
- Offers made before this rule have no length. They show as the last rate and are never applied automatically.
- The reason and the note to the family show on Finance's quotation list, the payment check, the bill page, the bill form, the Sales Head's list, the lead and the Mentor's Payment tab.
- A Mentor can quote fewer hours than the timetable holds. The builder warns, and the paid hours balance stops the classes.
- Migration `20270101120000_quotation_agreed_rates`. No new permissions.
