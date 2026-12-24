/** @jest-environment node */
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DuplicateWarning, type useDuplicateCheck } from '@/app/(app)/finance/components/FormBits';

const check = (over: Partial<ReturnType<typeof useDuplicateCheck>>) =>
  ({ warning: null, confirmed: false, setConfirmed: jest.fn(), blocked: false, caught: () => false, ...over }) as ReturnType<typeof useDuplicateCheck>;
const html = (c: ReturnType<typeof useDuplicateCheck>) => renderToStaticMarkup(React.createElement(DuplicateWarning, { check: c, confirm: 'This is a different payment' }));

describe('DuplicateWarning', () => {
  it('shows nothing until the API asks', () => {
    expect(html(check({}))).toBe('');
  });

  it('shows what looks the same, with a box to tick', () => {
    const out = html(check({ warning: 'SUB-0001 looks like the same payment.', blocked: true }));
    expect(out).toContain('SUB-0001 looks like the same payment.');
    expect(out).toContain('type="checkbox"');
    expect(out).toContain('This is a different payment');
    expect(out).toContain('role="alert"');
  });
});
