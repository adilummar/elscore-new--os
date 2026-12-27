import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TabKey } from './student-hub-view';
import { StudentTabs, tabLabelId } from './students/[id]/StudentTabs';

const html = (value: TabKey, complaints = 0) => renderToStaticMarkup(React.createElement(StudentTabs, { value, onChange: () => undefined, countOf: (k: TabKey) => (k === 'complaints' ? complaints : 0) }));

describe('the student tab row', () => {
  it('shows seven tabs and keeps the rest behind More', () => {
    const out = html('classes');
    expect(out.split('role="tab"').length - 1).toBe(7);
    expect(out).toContain('More');
    expect(out).not.toContain('Audit History');
    expect(out).toContain('aria-haspopup="menu"');
  });
  it('puts the open complaints count on More, so they are not missed', () => {
    expect(html('overview', 3)).toMatch(/More<span[^>]*>.*3/);
    expect(html('overview')).not.toContain('need attention');
  });
  it('gives More the name of the section open inside it, and that names the panel', () => {
    expect(html('audit')).toContain('Audit History');
    expect(html('audit', 3)).not.toContain('need attention');
    expect(html('complaints', 3)).toContain('need attention');
    expect(tabLabelId('audit')).toBe('tab-more');
    expect(tabLabelId('payment')).toBe('tab-payment');
  });
});
