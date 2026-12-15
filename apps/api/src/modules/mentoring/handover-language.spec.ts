import { LANGUAGE_KEY, TEACHING_LANGUAGE_KEY, withLegacyRows, withLegacyValues } from './handover-legacy';
import { withLiveSalesFields } from './handover-sales-live';

const row = (fieldKey: string, value: unknown) => ({ fieldKey, value, updatedAt: new Date('2026-12-01T00:00:00Z') });

describe('one class language: Preferred Teaching Language shows Preferred Language', () => {
  it('shows the Sales language under both names', () => {
    const { transferred } = withLiveSalesFields([{ field: LANGUAGE_KEY, value: 'English' }], [], { requirements: [] });
    expect(transferred.find((e) => e.field === TEACHING_LANGUAGE_KEY)?.value).toBe('English');
  });

  it('shows a Mentor-saved language under both names, over an older teaching language', () => {
    const rows = withLegacyRows([row(LANGUAGE_KEY, 'Hindi'), row(TEACHING_LANGUAGE_KEY, 'Tamil')]);
    expect(rows.filter((r) => r.fieldKey === LANGUAGE_KEY).map((r) => r.value)).toEqual(['Hindi']);
    expect(rows.filter((r) => r.fieldKey === TEACHING_LANGUAGE_KEY).map((r) => r.value)).toEqual(['Hindi']);
  });

  it('uses an older teaching language as the language when no Preferred Language was saved', () => {
    const rows = withLegacyRows([row(TEACHING_LANGUAGE_KEY, 'Tamil')]);
    expect(rows.find((r) => r.fieldKey === LANGUAGE_KEY)?.value).toBe('Tamil');
  });

  it('gives both names the same value in the value map the checklist and sections read', () => {
    const v = withLegacyValues(new Map<string, unknown>([[LANGUAGE_KEY, 'English']]));
    expect(v.get(TEACHING_LANGUAGE_KEY)).toBe('English');
    const older = withLegacyValues(new Map<string, unknown>([[TEACHING_LANGUAGE_KEY, 'Tamil']]));
    expect(older.get(LANGUAGE_KEY)).toBe('Tamil');
  });

  it('leaves both empty when no language is known', () => {
    expect(withLegacyRows([]).length).toBe(0);
    expect(withLegacyValues(new Map()).size).toBe(0);
  });
});
