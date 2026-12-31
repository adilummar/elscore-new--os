import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { Button } from './Button';

const html = (props: object) => renderToStaticMarkup(React.createElement(Button, props, 'Save'));

describe('Button blockedReason', () => {
  it('turns the button off and shows why as text, tied to the button for screen readers', () => {
    const out = html({ blockedReason: 'Write a reason first.' });
    expect(out).toContain('disabled=""');
    expect(out).toContain('Write a reason first.</span>');
    const id = /aria-describedby="([^"]+)"/.exec(out)?.[1];
    expect(out).toContain(`id="${id}"`);
    expect(out).not.toContain('title=');
  });

  it('adds nothing when there is no reason, and hides the reason while the button is working', () => {
    for (const blockedReason of [undefined, null, false, '']) expect(html({ blockedReason })).toMatch(/^<button(?![^>]*disabled="")/);
    expect(html({ blockedReason: 'Write a reason first.', isLoading: true })).not.toContain('Write a reason first.');
  });
});
