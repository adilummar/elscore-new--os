import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DemoHistory } from '@/app/(app)/demos/[id]/components/DemoHistory';

import { demoHistory } from './demo-history';

const ID = 'aea1bbf0-2450-4f57-b72c-5459bd80ec3f';
const admin = { id: ID, email: 'admin@x.test', employee: { firstName: 'System', lastName: 'Admin' } };
const audit = (id: string, action: string, createdAt: string, over = {}) => ({ id, action, createdAt, actorUserId: ID, actor: admin, ...over });
const stage = (id: string, newStage: string, changedAt: string, reason: string) => ({ id, newStage, changedAt, reason, changedByUser: admin });

describe('demoHistory', () => {
  it('shows one line per step, with the name and without system wording', () => {
    const lines = demoHistory({
      auditLogs: [audit('1', 'DEMO_BOOKED', '2026-12-28T05:20:00.110Z')],
      stageHistory: [stage('2', 'VALID_DEMO', '2026-12-28T05:20:00.093Z', 'Initial demo booking')],
    });
    expect(lines).toEqual([{ id: 'a-1', title: 'Demo booked', by: 'System Admin', at: '2026-12-28T05:20:00.110Z', note: null }]);
  });

  it('joins the status, feedback and stage records of one completion', () => {
    const lines = demoHistory({
      auditLogs: [audit('1', 'DEMO_STATUS_CHANGED', '2026-12-28T14:15:25.325Z', { newValue: { status: 'COMPLETED' } }), audit('2', 'DEMO_FEEDBACK_SUBMITTED', '2026-12-28T14:15:25.327Z')],
      stageHistory: [stage('3', 'COMPLETED', '2026-12-28T14:15:25.285Z', 'Authoritative completion gate satisfied')],
    });
    expect(lines.map((l) => l.title)).toEqual(['Demo completed']);
  });

  it('keeps a typed reason, keeps repeated steps apart, and uses when a demo was moved, not its new date', () => {
    const lines = demoHistory({
      auditLogs: [audit('1', 'DEMO_RESCHEDULED', '2026-12-28T12:03:44Z', { reason: 'Parent travelling' }), audit('2', 'DEMO_RESCHEDULED', '2026-12-28T13:21:49Z', { reason: 'Second chance' })],
      booking: { rescheduleHistory: [{ id: '3', rescheduledAt: '2026-12-28T12:03:44Z', newDate: '2027-01-05T00:00:00Z', reason: 'Parent travelling' }] },
    });
    expect(lines.map((l) => [l.at, l.note])).toEqual([['2026-12-28T13:21:49Z', 'Second chance'], ['2026-12-28T12:03:44Z', 'Parent travelling']]);
  });

  it('never shows an id, even when the person is unknown', () => {
    const demo = { auditLogs: [{ id: '1', action: 'DEMO_BOOKED', createdAt: '2026-12-28T05:20:00Z', actorUserId: ID, actor: null }] };
    const html = renderToStaticMarkup(React.createElement(DemoHistory, { demo }));
    expect(html).toContain('Demo booked');
    expect(html).not.toContain(ID);
    expect(html).not.toContain('>By ');
  });

  it('shows only the step, with who and when closed until it is clicked', () => {
    const html = renderToStaticMarkup(React.createElement(DemoHistory, { demo: { auditLogs: [audit('1', 'DEMO_BOOKED', '2026-12-28T05:20:00Z')] } }));
    const [closed, inside] = html.split('</summary>');
    expect(closed).toContain('Demo booked');
    expect(closed).not.toContain('System Admin');
    expect(closed).not.toMatch(/<details[^>]* open/);
    expect(inside).toContain('By System Admin');
  });

  it('shows the five newest steps first, with a way to see the rest', () => {
    const auditLogs = Array.from({ length: 7 }, (_, i) => audit(String(i), 'DEMO_WHATSAPP_SHARED', `2026-12-28T0${i}:00:00Z`));
    const html = renderToStaticMarkup(React.createElement(DemoHistory, { demo: { auditLogs } }));
    expect(html.match(/WhatsApp message opened/g)).toHaveLength(5);
    expect(html).toContain('Show all 7');
  });
});
