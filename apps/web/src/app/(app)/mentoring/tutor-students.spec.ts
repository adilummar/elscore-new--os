import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { fetchApi } from '@/lib/api/client';

import { PlanCard, ProfileView } from '../tutor-portal/TutorStudentProfile';
import { StudentList } from '../tutor-portal/TutorStudents';
import { tutorPortalApiAction } from '../tutor-portal/actions';
import { MonthlyPlan, StudentProfile, StudentRow, classDayText, findStudents, linesOf, planTime } from '../tutor-portal/students-view';

jest.mock('@/lib/api/client', () => ({ fetchApi: jest.fn() }));

const TODAY = '2026-11-18';
const plan: MonthlyPlan = { description: 'Build reading confidence', objectives: '', topics: '1. Tenses\n- Articles', outcomes: '', startsOn: '2026-11-09', endsOn: '2026-12-08', updating: false };
const next = { subjectId: 'en', subjectName: 'English', date: TODAY, startMinute: 900, endMinute: 960 };
const row: StudentRow = { id: 'act-A', name: 'Student Alpha', grade: 'Grade 8', curriculum: 'CBSE', status: 'ACTIVE', subjects: [{ id: 'en', name: 'English' }], nextClass: next };
const other: StudentRow = { ...row, id: 'act-B', name: 'Student Beta', status: 'PAUSED', subjects: [{ id: 'ma', name: 'Mathematics' }], nextClass: null };
const time = { dayOfWeek: 1, frequency: 'WEEKLY', week: null, occurrences: [], startMinute: 900, endMinute: 960 };
const english = { id: 'en', name: 'English', grade: 'Grade 8', startDate: '2026-11-09', sessions: [time], nextClass: next, plan };
const profile: StudentProfile = { ...row, language: 'English', school: null, mentorName: 'Mira Mentor', reviewDate: '2026-12-08', subjectDetails: [english] };
const text = (el: React.ReactElement) => renderToStaticMarkup(el).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('My students', () => {
  it('links every student to their profile with subject, status and next class', () => {
    const html = renderToStaticMarkup(React.createElement(StudentList, { rows: [row, other], today: TODAY }));
    expect(html).toContain('href="/tutor-portal/students/act-A"');
    for (const part of ['Student Alpha', 'Grade 8, CBSE', 'Paused', 'Mathematics', 'Today, ', 'None in the next 2 weeks', '2 students']) expect(html.replace(/<!-- -->/g, '')).toContain(part);
    expect(text(React.createElement(StudentList, { rows: [], today: TODAY }))).toContain('No students yet');
  });

  it('finds by name and by subject', () => {
    expect(findStudents([row, other], ' beta ', '')).toEqual([other]);
    expect(findStudents([row, other], '', 'en')).toEqual([row]);
    expect(findStudents([row, other], 'beta', 'en')).toEqual([]);
  });
});

describe('the student profile', () => {
  it('shows the subject, class times and the monthly plan', () => {
    const t = text(React.createElement(ProfileView, { p: profile, today: TODAY }));
    for (const part of ['Mira Mentor', 'English monthly plan', '9 Nov 2026 to 8 Dec 2026', 'Day 10 of 30', 'Tenses', 'Every Monday', 'Teaching since']) expect(t).toContain(part);
    expect(t).not.toContain('Expected outcomes'); // an empty part is left out
    expect(text(React.createElement(ProfileView, { p: { ...profile, school: '' }, today: TODAY }))).toContain('School Not set');
  });

  it('has subject tabs only when the tutor teaches more than one', () => {
    const render = (p: StudentProfile) => renderToStaticMarkup(React.createElement(ProfileView, { p, today: TODAY }));
    expect(render(profile)).not.toContain('Subjects you teach');
    expect(render({ ...profile, subjectDetails: [english, { ...english, id: 'ma', name: 'Mathematics' }] })).toContain('aria-label="Subjects you teach"');
  });

  it('says when there is no plan, and when an approved plan is being changed', () => {
    expect(text(React.createElement(PlanCard, { plan: null, today: TODAY }))).toContain('No plan yet');
    expect(text(React.createElement(PlanCard, { plan: { ...plan, updating: true, endsOn: null }, today: TODAY }))).toMatch(/last approved version.*From 9 Nov 2026, end date not set/);
  });

  it('works out the time passed and the regular class days', () => {
    expect(planTime(plan, '2026-11-08')).toEqual({ percent: 0, text: 'Starts in 1 day' });
    expect(planTime(plan, '2026-12-08')).toEqual({ percent: 100, text: 'Day 30 of 30' });
    expect(planTime(plan, '2026-12-09')).toEqual({ percent: 100, text: 'Ended' });
    expect(planTime({ ...plan, endsOn: null }, TODAY)).toBeNull();
    expect(classDayText({ ...time, frequency: 'BIWEEKLY', week: 2 })).toBe('Week 2, Monday');
    expect(classDayText({ ...time, frequency: 'MONTHLY', occurrences: ['FIRST', 'THIRD'] })).toBe('First and third Monday');
    expect(linesOf('1. Tenses\n\n- Articles\r\n2026 paper')).toEqual(['Tenses', 'Articles', '2026 paper']);
  });
});

describe('the students request', () => {
  it('reads only, and refuses any other path', async () => {
    (fetchApi as jest.Mock).mockResolvedValue([]);
    await expect(tutorPortalApiAction('/tutor-portal/students')).resolves.toMatchObject({ ok: true });
    await expect(tutorPortalApiAction('/tutor-portal/students/abcdef12-3456')).resolves.toMatchObject({ ok: true });
    for (const bad of ['/tutor-portal/students?tutor=x', '/tutor-portal/students/../x', '/tutor-portal/students/abcdef123456/plan']) await expect(tutorPortalApiAction(bad)).resolves.toMatchObject({ ok: false });
    await expect(tutorPortalApiAction('/tutor-portal/students', 'POST', {})).resolves.toMatchObject({ ok: false });
  });
});
