import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mockHas = jest.fn();
jest.mock('@/components/providers/AuthProvider', () => ({ usePermissions: () => ({ hasPermission: mockHas }) }));
jest.mock('./tutor-record-actions', () => ({ getTutorComplaints: jest.fn() }));

import { TutorComplaints, TutorComplaintsView } from './TutorComplaints';

const item = { id: 'c-1', at: '2026-12-09T09:00:00Z', student: 'Riya P', raisedBy: 'PARENT', title: 'Late to class', category: 'TUTOR', priority: 'HIGH', status: 'NEW', description: 'Joined late', resolution: null };

describe('complaints about a tutor', () => {
  it('shows nothing at all to someone without tutor.feedback.read, such as the tutor', () => {
    mockHas.mockReturnValue(false);
    expect(renderToStaticMarkup(React.createElement(TutorComplaints, { tutorId: 't-1' }))).toBe('');
    expect(mockHas).toHaveBeenCalledWith('tutor.feedback.read');
  });

  it('shows staff the count and each complaint', () => {
    const html = renderToStaticMarkup(React.createElement(TutorComplaintsView, { data: { total: 1, open: 1, items: [item] }, name: 'Asha K', startOpen: true }));
    for (const part of ['1 complaint about Asha K, 1 open', 'Late to class', 'From the parent, Riya P', 'Joined late', 'The tutor never sees these']) expect(html).toContain(part);
  });

  it('says so when there are none', () => {
    expect(renderToStaticMarkup(React.createElement(TutorComplaintsView, { data: { total: 0, open: 0, items: [] } }))).toContain('No complaints about this tutor.');
  });
});
