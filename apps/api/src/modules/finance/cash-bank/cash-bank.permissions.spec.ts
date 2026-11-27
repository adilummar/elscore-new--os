import { readFileSync } from 'fs';
import { join } from 'path';

import { PERMISSIONS_KEY } from '../../../common/rbac/require-permissions.decorator';

import { CashBankController } from './cash-bank.controller';
import { ReconciliationController } from './reconciliation.controller';

const controllers = [CashBankController, ReconciliationController];
const handlers = controllers.flatMap((c) =>
  Object.getOwnPropertyNames(c.prototype)
    .filter((n) => n !== 'constructor')
    .map((name) => ({ controller: c, name })),
);
type Handler = (typeof handlers)[number];
const permsOf = (h: Handler): string[] =>
  Reflect.getMetadata(PERMISSIONS_KEY, (h.controller.prototype as unknown as Record<string, object>)[h.name]);
// Handler names are unique except get/list, which this helper is never used for.
const required = (name: string): string[] => permsOf(handlers.find((h) => h.name === name)!);

describe('Cash & Bank permission contract', () => {
  it('every endpoint declares a permission (nothing is open to any logged-in user)', () => {
    expect(handlers.length).toBeGreaterThan(10);
    for (const h of handlers) {
      expect({ name: h.name, permissions: permsOf(h)?.length > 0 }).toEqual({ name: h.name, permissions: true });
    }
  });

  it('approval, reversal and account closure use their own stricter permissions', () => {
    expect(required('approveTransfer')).toEqual(['finance.transfer.approve']);
    expect(required('reverse')).toEqual(['finance.ledger.reverse']);
    expect(required('deactivate')).toEqual(['finance.account.close']);
    expect(required('setRate')).toEqual(['finance.exchange-rate.manage']);
    expect(required('confirmTransfer')).toEqual(['finance.transfer.create']);
    expect(required('approve')).toEqual(['finance.reconciliation.approve']);
    expect(required('adjust')).toEqual(['finance.reconciliation.manage', 'finance.ledger.reverse']);
    expect(required('recordMissing')).toEqual(['finance.reconciliation.manage', 'finance.ledger.post']);
  });

  it('every permission used by the controller exists in the seed', () => {
    const seed = readFileSync(join(__dirname, '../../../../prisma/seed.ts'), 'utf8');
    const used = new Set(handlers.flatMap(permsOf));
    for (const code of used) {
      expect({ code, seeded: seed.includes(`code: '${code}'`) }).toEqual({ code, seeded: true });
    }
  });
});
