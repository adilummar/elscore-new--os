import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('@/components/providers/AuthProvider', () => ({ usePermissions: () => ({ hasPermission: () => true }), useAuth: () => ({ effectiveUser: { id: 'sales-1' } }) }));

import { StudentWorkspace } from '@/app/(app)/leads/[id]/components/StudentWorkspace';

const student = (enrollmentState: string) => ({ id: 's1', firstName: 'Omar', lastName: 'Test', enrollmentState, requirements: [{ id: 'r1', subject: { name: 'Maths' }, curriculum: { name: 'CBSE' }, grade: { name: 'Grade 8' }, monthlyHours: 8, hoursPeriod: 'WEEKLY' }] });
const render = (state: string) => renderToStaticMarkup(React.createElement(StudentWorkspace, { lead: { id: 'l1', status: 'ENROLLED', students: [student(state)] }, onUpdate: () => undefined }));

describe('the Sales student page after enrolment', () => {
  it('offers only a new subject or another child, and says the child is with Mentoring', () => {
    const html = render('ENROLLED');
    expect(html).toContain('Add Subject');
    expect(html).toContain('+ Add Another Student');
    expect(html).toContain('With Mentoring');
    for (const gone of ['Edit Student', '>Edit<', 'Delete', 'From the Mentor', 'Actions']) expect(html).not.toContain(gone);
  });

  it('keeps every action before that', () => {
    const html = render('NOT_ENROLLED');
    for (const there of ['Edit Student', 'Add Subject', '>Edit<', 'Delete', 'Actions']) expect(html).toContain(there);
    // One edit button per student; the second one in the header is gone (owner request 2026-12-31).
    expect(html).not.toContain('Edit Student Details');
    expect(html).not.toContain('With Mentoring');
  });
});
