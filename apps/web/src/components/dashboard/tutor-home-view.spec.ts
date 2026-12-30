import type { ClassItem } from '@/app/(app)/mentoring/class-view';
import type { ExamItem } from '@/app/(app)/mentoring/exam-view';
import { classesOn, hoursOf, tutorTodo } from './tutor-home-view';
import { demoViewOf, stageOfView, toTodayDemo } from './demo-home-view';

const cls = (key: string, date: string, state: ClassItem['state'], startMinute = 600, extra: Partial<ClassItem> = {}) =>
  ({ key, date, state, startMinute, endMinute: startMinute + 60, studentName: `Student ${key}`, subjectName: 'Maths', returned: null, sla: null, ...extra }) as unknown as ClassItem;
const exam = (id: string, conducted: boolean | null, receipt: string, evaluation: string) =>
  ({ id, conducted, date: '2026-12-08', studentName: 'Asha', subjectName: 'Physics', items: [{ kind: 'TUTOR_RECEIPT', status: receipt }, { kind: 'TUTOR_EVALUATION', status: evaluation }] }) as unknown as ExamItem;

describe('tutorTodo', () => {
  it('lists returned updates first, then updates owed oldest first, then exam work', () => {
    const todo = tutorTodo(
      [cls('b', '2026-12-08', 'AWAITING_TUTOR_UPDATE'), cls('a', '2026-12-07', 'AWAITING_TUTOR_UPDATE'), cls('r', '2026-12-09', 'RETURNED_FOR_CORRECTION', 600, { returned: { reason: 'Topics missing', kind: 'X' } } as Partial<ClassItem>), cls('v', '2026-12-08', 'VERIFIED')],
      [exam('e1', true, 'DONE', 'PENDING'), exam('e2', true, 'PENDING', 'PENDING'), exam('e3', false, 'PENDING', 'PENDING'), exam('e4', true, 'DONE', 'DONE')],
    );
    expect(todo.map((t) => t.id)).toEqual(['returned-r', 'update-a', 'update-b', 'evaluate-e1', 'receipt-e2']);
    expect(todo.map((t) => t.href)).toEqual([...Array(3).fill('/tutor-portal/class-updates'), ...Array(2).fill('/tutor-portal/exams')]);
    expect(todo[0]).toMatchObject({ tone: 'danger', detail: 'Sent back: Topics missing' });
  });

  it('is empty when nothing waits on the tutor', () => {
    expect(tutorTodo([cls('s', '2026-12-09', 'SCHEDULED')], [])).toEqual([]);
  });
});

describe('classesOn', () => {
  it("keeps one day's classes in time order with cancelled ones last", () => {
    const day = classesOn([cls('late', '2026-12-09', 'SCHEDULED', 900), cls('x', '2026-12-09', 'CANCELLED', 500), cls('early', '2026-12-09', 'SCHEDULED', 540), cls('other', '2026-12-08', 'SCHEDULED')], '2026-12-09');
    expect(day.map((c) => c.key)).toEqual(['early', 'late', 'x']);
  });
});

describe('helpers', () => {
  it('shows minutes as hours', () => {
    expect(hoursOf(360)).toBe('6 h');
    expect(hoursOf(90)).toBe('1.5 h');
  });

  it('accepts only known Demos views', () => {
    expect(demoViewOf('overdue')).toBe('overdue');
    expect(demoViewOf('pending')).toBe('pending');
    expect(demoViewOf('<script>')).toBe('all');
    expect(demoViewOf(null)).toBe('all');
    expect(stageOfView('completed')).toBe('COMPLETED');
    expect(stageOfView('ready_for_sales')).toBe('LINK_SHARED');
    expect(stageOfView('overdue')).toBe('');
  });

  it('reads a demo the way the Demos list does, falling back to the booking session', () => {
    const d = toTodayDemo({ id: '1', scheduledAt: 'bad', status: 'SCHEDULED', operationalStage: 'PREPARATION', student: { firstName: 'Asha', lastName: 'K' }, booking: { sessions: [{ subject: { name: 'Maths' }, grade: { name: 'Grade 8' }, tutorAssignments: [{ tutor: { employee: { firstName: 'Ravi' } } }] }] } });
    expect(d).toMatchObject({ student: 'Asha K', subject: 'Maths, Grade 8', tutor: 'Ravi', time: '' });
    expect(toTodayDemo({ id: '2', scheduledAt: '2026-12-09T10:00:00Z' }).tutor).toBeNull();
  });
});
