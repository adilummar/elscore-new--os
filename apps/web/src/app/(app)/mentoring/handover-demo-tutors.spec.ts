import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { HandoverOverview } from './students/[id]/HandoverOverview';

const handover = { transferredFields: [{ field: 'academic.subjects', value: [{ requirementId: 'r1', subjectId: 's-fr', subject: 'French', grade: 'Grade 8', monthlyHours: '4', addedByMentor: false }] }] };
const render = (demoTutors?: any[]) => renderToStaticMarkup(React.createElement(HandoverOverview, { handover, demoTutors }));

describe('the demo tutor in the admission handover', () => {
  it('names each demo tutor with the subject, and the name alone when the subject is no longer taken', () => {
    const html = render([{ subjectId: 's-fr', tutorProfileId: 'tp', tutorName: 'Rafsal K' }, { subjectId: 's-gone', tutorProfileId: null, tutorName: 'Priya Das' }]);
    expect(html).toContain('Demo tutors');
    expect(html).toContain('>Priya Das<');
    expect(html).toContain('French: Rafsal K');
  });

  it('names the demo coordinator, also before the demo is held', () => {
    const html = renderToStaticMarkup(React.createElement(HandoverOverview, { handover, demoCoordinators: [{ subjectId: 's-fr', coordinatorName: 'Nisha P' }] }));
    expect(html).toContain('Demo coordinator<');
    expect(html).toContain('French: Nisha P');
    expect(render()).not.toContain('Demo coordinator');
  });

  it('says nothing without a completed demo', () => {
    expect(render([])).not.toContain('Demo tutor');
    expect(render()).not.toContain('Demo tutor');
  });
});
