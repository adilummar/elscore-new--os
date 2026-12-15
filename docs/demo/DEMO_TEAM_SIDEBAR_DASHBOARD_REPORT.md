# Demo team: sidebar and dashboard report

Date: 2026-12-14
Scope: Demo Head, Demo Admin, Demo Coordinator (the "Demo section").
Code read: branch `claude/book-demo-prefill` (newest staging line). The `main` branch has an older, simpler demo module and is not the reference here.
Status: report only. No code changed.

---

## 1. What the Demo team does (their duty)

The Demo team takes a demo after Sales books it and runs it until the demo is done. Each demo moves through fixed stages:

| # | Stage | Who acts | What they do |
|---|---|---|---|
| 1 | Valid demo | System | Sales books the demo. A coordinator is picked by round robin (least loaded first). |
| 2 | Preparation | Coordinator | Reads the student's needs and writes the class briefing for the tutor. |
| 3 | Tutor assigned | Coordinator | Picks a tutor for every subject session (subject, grade, curriculum match, no clash). |
| 4 | Link shared | Coordinator | Records the meeting link (Meet, Zoom, Teams). The demo then shows in Sales' "Ready for Sales" queue. |
| 5 | Parent confirmed | Sales | Sales calls or WhatsApps the parent and confirms. The Demo team does not do this. |
| 6 | Completed | Coordinator or tutor | Records the outcome, the demo report and the optional review of the tutor. |
| - | No-show, Cancelled, Rescheduled | Coordinator, Head | Exceptions. A reschedule resets the link and the parent confirmation. |

Since 2026-12-10 there is one demo per subject. A family with two children and three subjects has several demos, and the lead becomes Demo Completed only when all of them are finished.

### Role split today (from the seed)

| Capability | Demo Head | Demo Admin | Demo Coordinator |
|---|:-:|:-:|:-:|
| See demos | Whole company | Whole company | Only demos assigned to them |
| Prepare, assign tutor, share link | Yes | Yes | Yes (own) |
| Reschedule, cancel | Yes | Yes | Reschedule (own) |
| Mark no-show | Yes | Yes | Yes (own) |
| Complete demo | Yes | Yes | Yes (own) |
| Reassign coordinator | Yes | Yes | No |
| Saved meeting links | Manage | No | No |
| Company demo reports | Yes | No | No |
| Operational demo reports | Yes | Yes | No |
| Edit family details (until handover) | Yes | Yes | Yes (their families) |
| Team performance reviews | Yes | No | No |
| Tutor profiles and tutor feedback | Read | Read | Read and write feedback |

---

## 2. What their sidebar shows today

Worked out from `apps/web/src/components/layout/sidebar-navigation.ts` and the seed permissions.

| Demo Head | Demo Admin | Demo Coordinator |
|---|---|---|
| Dashboard | Dashboard | Dashboard |
| **Me:** Attendance, Leaves | **Me:** Attendance, Leaves, My performance | **Me:** Attendance, Leaves, My performance |
| **Sales:** Leads, Demos, Meeting links | **Sales:** Leads, Demos | **Sales:** Leads, Demos |
| **People:** Employees, Performance | **People:** Employees | **People:** Employees |

(Employees comes from `employee.read`; for a coordinator the API limits it to tutors.)

**Step 1 done (branch `feature/demo-team-sidebar`):** Demo staff now get a "Demos" section instead of "Sales": All demos (My demos for a coordinator), Today, Overdue, No tutor, Families, and Meeting links for the Demo Head. Each queue link opens the matching tab, and the Demos page tabs now update the address so the sidebar follows.

### Problems with the current sidebar

1. **Demo work sits under a "Sales" heading.** The Demo team is not Sales. They should see a "Demos" section of their own.
2. **Only one real work link ("Demos").** Every queue (my queue, no tutor, overdue, today) hides behind tabs on one page. The person must open the page and pick a tab each time.
3. **No reports page.** `demo.reports.company` and `demo.reports.operational` exist in the seed and the spec defines the formulas, but no page uses them. The Demo Head has no Reports link at all.
4. **No tutor list.** Choosing a tutor is the coordinator's main job, but tutors can only be searched inside the Assign Tutor pop-up. There is no page to browse tutors by subject, grade and free time.
5. **No calendar.** Demos are a time-based job. There is only a table; no day or week view by time or by tutor.
6. **No control over the coordinator round robin.** Round robin runs from database records (`roundRobinCoordinatorState`). The Demo Head cannot mark a coordinator inactive or on leave, or see each coordinator's load. Sales has `/sales/round-robin`; the Demo team has nothing similar.
7. **"Leads" is a confusing name for them.** They only see the families of their own demos, and only to fix student, subject and parent details. "Families" or "Demo families" says what it is.
8. **Demo Head cannot see the team's attendance or approve leave.** They manage people (performance reviews) but have no team attendance or leave view.

---

## 3. Recommended sidebar

Order follows how often each link is used. Items marked **New page** need building; the rest reuse pages that exist today.

### Demo Coordinator

```
Dashboard                         (Demo home, "my day" version)
DEMOS
  My queue          /demos?view=my_queue        existing tab, own link
  Today             /demos?view=today           existing tab, own link
  All my demos      /demos                      existing
  Calendar          /demos/calendar             New page
  Tutors            /demos/tutors               New page (read-only, scoped)
  Families          /leads                      existing, renamed
ME
  Attendance, Leaves, My performance            existing
```

### Demo Admin

```
Dashboard                         (Demo home, operations version)
DEMOS
  All demos         /demos                      existing
  Needs action      /demos?view=overdue         existing tab, own link (overdue + no tutor + no coordinator)
  Calendar          /demos/calendar             New page
  Tutors            /demos/tutors               New page
  Families          /leads                      existing, renamed
  Reports           /demos/reports              New page (operational only)
ME
  Attendance, Leaves, My performance            existing
```

### Demo Head

```
Dashboard                         (Demo home, team version)
DEMOS
  All demos         /demos                      existing
  Needs action      /demos?view=overdue         existing tab, own link
  Calendar          /demos/calendar             New page
  Tutors            /demos/tutors               New page
  Families          /leads                      existing, renamed
  Meeting links     /demos/meeting-links        existing
DEMO TEAM
  Coordinators      /demos/coordinators         New page (round robin on/off, load per coordinator)
  Reports           /demos/reports              New page (company + operational)
  Performance       /settings/performance       existing
  Team attendance   /staffs                     existing, needs a permission (see section 6)
ME
  Attendance, Leaves                            existing
```

### Must-have vs. later

| Priority | Item | Why |
|---|---|---|
| Must | Own "Demos" section heading (not "Sales") | Cheap; removes confusion on day one. |
| Must | Queue shortcuts (My queue, Today, Needs action) | Uses existing tabs; saves clicks on every demo. |
| Must | Rename Leads to Families for the Demo team | Label only. |
| Must | Coordinators page (round robin + load) | Without it, a coordinator on leave still gets new demos. |
| Must | Reports page | Permissions already exist; Demo Head has no numbers today. |
| Should | Tutors page | Main daily lookup for coordinators. |
| Should | Calendar | Spot clashes and gaps by time and by tutor. |
| Later | Team attendance and leave approval for Demo Head | Needs an owner decision on scope. |

---

## 4. Recommended dashboard

One Demo home already exists (`apps/web/src/components/dashboard/DemoHome.tsx`). All three roles get the same screen: "Needs attention" tiles (outcome not recorded, no tutor, no coordinator, ready for Sales), "Overview" tiles (today, completed today, upcoming, my queue) and a list of today's demos.

It is a good base. The gap is that the Coordinator and the Head need different things.

### Coordinator: "my day"

1. **My next demo** card at the top: time, student, subject, tutor, link, with one button for the next step (Start preparation, Assign tutor, Add link, Complete).
2. **My to-do tiles** (only their own demos): needs preparation, needs tutor, needs link, outcome not recorded.
3. **My demos today**, as a time list (already exists, but filter to their own).
4. **Waiting on Sales**: their demos with link shared and parent not yet confirmed, so they know which ones may not happen.
5. Remove the "No coordinator" tile for them; they cannot act on it.

### Demo Admin: "operations"

Keep today's screen, and add:

1. **Stage ribbon** with counts for all nine stages, each opening the filtered list.
2. **Stuck demos**: in Preparation more than 4 hours, or Tutor assigned without a link more than 2 hours (thresholds from the spec, section 11).
3. **Today by tutor**: who teaches what and when, to spot clashes.

### Demo Head: "team"

Everything the Admin sees, plus:

1. **Coordinator load**: active demos per coordinator, with round robin on/off.
2. **This week's numbers** (formulas already written in the spec, section 11):
   - Show rate = completed / (completed + no-show)
   - Parent confirmation rate = confirmed / link shared
   - Time to tutor assignment (average)
   - Booked to completed conversion
3. **Tutor quality**: tutors with most no-shows or weakest demo reviews this month, linking to the tutor record.

### Tiles per role (summary)

| Tile | Coordinator | Admin | Head |
|---|:-:|:-:|:-:|
| My next demo | Yes | | |
| Needs preparation / tutor / link (own) | Yes | | |
| Outcome not recorded | Own | All | All |
| No tutor yet | Own | All | All |
| No coordinator | | Yes | Yes |
| Waiting on Sales (parent confirmation) | Own | All | All |
| Stage ribbon | | Yes | Yes |
| Stuck demos | | Yes | Yes |
| Coordinator load | | | Yes |
| Weekly rates (show, confirmation, time to tutor) | | | Yes |
| Today's demos list | Own | All | All |

---

## 5. Suggested build order

1. **Sidebar only** (no new pages): "Demos" heading for Demo roles, queue shortcuts, rename Leads to Families. Small, UI-only.
2. **Dashboard split**: Coordinator "my day" version and Head "team" version on top of `DemoHome`. Needs the summary endpoint to return own-only counts for coordinators and a few new counts (needs preparation, needs link, stuck).
3. **Coordinators page**: list coordinators, on/off for round robin, active load. Needs an API to update `roundRobinCoordinatorState`.
4. **Reports page**: the four rates and coordinator workload, by date range. Needs a reports endpoint guarded by `demo.reports.company` / `demo.reports.operational`.
5. **Tutors page** and **Calendar**: reuse `GET /demos/tutors/search` and the demo list API.

---

## 6. Decisions needed from the owner

1. Should the Demo team keep the "Families" (Leads) link, or reach families only from inside a demo?
2. Should the Demo Head see team attendance and approve the Demo team's leave? (Needs `attendance.read.team` and leave approval for Demo roles.)
3. Should a coordinator see other coordinators' demos (read-only), for example to cover a colleague on leave?
4. Who turns a coordinator on or off for round robin: Demo Head only, or Demo Admin too?
5. Are the "stuck" limits from the spec right: 4 hours in Preparation, 2 hours without a link?
6. Should the Demo Admin see company reports, or only operational reports as now?
