import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DemoSteps } from '@/app/(app)/demos/[id]/components/DemoSteps';

const render = (stage: string) => renderToStaticMarkup(React.createElement(DemoSteps, { stage }));

describe('DemoSteps', () => {
  it('fills the bar up to the step reached and marks it', () => {
    const html = render('PARENT_CONFIRMATION');
    expect(html).toContain('Step 5 of 6: Parent confirmed');
    expect(html.match(/bg-brand-600/g)).toHaveLength(5);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
  });

  it('shows nothing for a cancelled or no-show demo', () => {
    expect(render('CANCELLED')).toBe('');
    expect(render('NOT_SHOW')).toBe('');
  });
});
