import { subjectOptions } from './subject-options';

const subjects = [{ id: 'maths' }, { id: 'physics' }, { id: 'english' }];
const ids = (chosen: (string | null)[], own?: string) => subjectOptions(subjects, chosen, own).map((s) => s.id);

describe('subjects offered for a student', () => {
  it('leaves out the subjects already chosen', () => {
    expect(ids(['maths', ''])).toEqual(['physics', 'english']);
    expect(ids(['maths', 'physics', 'english'])).toEqual([]);
  });

  it('keeps the box its own subject', () => {
    expect(ids(['maths', 'physics'], 'maths')).toEqual(['maths', 'english']);
  });

  it('offers everything when nothing is chosen', () => {
    expect(ids([])).toHaveLength(3);
    expect(ids(['', null])).toHaveLength(3);
  });
});
