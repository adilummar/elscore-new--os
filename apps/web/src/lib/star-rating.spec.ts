import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { StarRating, Stars } from '@/components/ui/StarRating';

const input = (value: number) => renderToStaticMarkup(React.createElement(StarRating, { value, onChange: () => undefined, label: 'Overall demo rating' }));
const filled = (html: string) => (html.match(/fill-amber-400/g) ?? []).length;

describe('StarRating', () => {
  it('fills every star up to the chosen one and says it in words', () => {
    const html = input(4);
    expect(filled(html)).toBe(4);
    expect(html.match(/type="radio"/g)).toHaveLength(5);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toContain('aria-label="4 stars, Very good"');
    expect(html).toContain('>Very good<');
  });

  it('starts empty and asks for a rating', () => {
    expect(filled(input(0))).toBe(0);
    expect(input(0)).toContain('Tap a star to rate');
  });

  it('shows a saved rating as a number and stars', () => {
    const html = renderToStaticMarkup(React.createElement(Stars, { value: 3 }));
    expect(filled(html)).toBe(3);
    expect(html).toContain('3 out of 5 stars');
  });
});
