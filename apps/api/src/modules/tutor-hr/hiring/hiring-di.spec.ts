import 'reflect-metadata';

/**
 * Regression: a circular import (candidate -> follow-up -> demo -> candidate) once left
 * HiringCandidateService undefined in HiringDemoService's constructor metadata, so the API crashed on boot.
 */
describe('hiring services dependency metadata', () => {
  it('resolves every HiringDemoService constructor dependency when loaded candidate-first', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('./hiring-candidate.service');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { HiringDemoService } = require('./hiring-demo.service');
    const types: unknown[] = Reflect.getMetadata('design:paramtypes', HiringDemoService);
    expect(types.length).toBeGreaterThan(0);
    types.forEach((t) => { expect(t).toBeDefined(); expect(t).not.toBe(Object); });
  });
  it('resolves HiringEvaluationService dependencies loaded follow-up-first', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('./hiring-follow-up.service');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { HiringEvaluationService } = require('./hiring-evaluation.service');
    const types: unknown[] = Reflect.getMetadata('design:paramtypes', HiringEvaluationService);
    types.forEach((t) => { expect(t).toBeDefined(); expect(t).not.toBe(Object); });
  });
});
