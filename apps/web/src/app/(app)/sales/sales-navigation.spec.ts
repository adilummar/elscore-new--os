import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('next/navigation', () => ({ usePathname: () => '/sales' }));

import { SalesNavigation } from './SalesNavigation';

const markup = (isSalesHead: boolean) => renderToStaticMarkup(React.createElement(SalesNavigation, { isSalesHead, canManageRR: isSalesHead, canQuote: true }));

describe('Sales tabs', () => {
  it('shows Distribution History to the Sales Head', () => expect(markup(true)).toContain('/sales/round-robin/history'));
  it('hides it from a Sales Counsellor', () => {
    expect(markup(false)).not.toContain('/sales/round-robin/history');
    expect(markup(false)).toContain('/sales/targets');
  });
  it('shows Quotations to a Sales Counsellor too', () => expect(markup(false)).toContain('/sales/quotations'));
});
