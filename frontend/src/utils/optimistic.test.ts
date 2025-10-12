import { applyOptimisticOverlay, PendingMutation, CompanyLike } from './optimistic';

function makeCompany(id: number, column: string, name = `C${id}`): CompanyLike {
  return { id: id.toString(), column, company_name: name };
}

describe('applyOptimisticOverlay', () => {
  test('bulk-move adjusts items and totals using pre-move snapshot', () => {
    const companies = [makeCompany(1, 'A'), makeCompany(2, 'A'), makeCompany(3, 'B')];
    const totals = { A: 2, B: 1 };
    const muts: PendingMutation[] = [
      { jobId: 'j1', kind: 'bulk-move', to: 'B', companyIds: [1, 2] },
    ];

    const { companies: out, totals: t } = applyOptimisticOverlay(companies, totals, muts);
    expect(out.map((c) => c.column)).toEqual(['B', 'B', 'B']);
    expect(t).toEqual({ A: 0, B: 3 });
  });

  test('move-all empties source totals and moves visible items', () => {
    const companies = [makeCompany(1, 'X'), makeCompany(2, 'Y'), makeCompany(3, 'X')];
    const totals = { X: 5, Y: 2 };
    const muts: PendingMutation[] = [
      { jobId: 'j2', kind: 'move-all', source: 'X', target: 'Y' },
    ];

    const { companies: out, totals: t } = applyOptimisticOverlay(companies, totals, muts);
    expect(out.map((c) => c.column)).toEqual(['Y', 'Y', 'Y']);
    expect(t).toEqual({ X: 0, Y: 7 });
  });

  test('multiple bulk moves use each pre-move snapshot (order matters)', () => {
    const companies = [makeCompany(1, 'A'), makeCompany(2, 'A'), makeCompany(3, 'B'), makeCompany(4, 'B')];
    const totals = { A: 2, B: 2 };
    const muts: PendingMutation[] = [
      { jobId: 'j1', kind: 'bulk-move', to: 'B', companyIds: [1] },
      { jobId: 'j2', kind: 'bulk-move', to: 'A', companyIds: [3] },
    ];

    const { companies: out, totals: t } = applyOptimisticOverlay(companies, totals, muts);
    // After first move: A->B for id=1 => A:1, B:3; then second move B->A for id=3 => A:2, B:2
    const columns = out.reduce<Record<string, number>>((acc, c) => { acc[c.column] = (acc[c.column] ?? 0) + 1; return acc; }, {});
    expect(columns).toEqual({ A: 2, B: 2 });
    expect(t).toEqual({ A: 2, B: 2 });
  });

  test('bulk then move-all overlay', () => {
    const companies = [makeCompany(1, 'A'), makeCompany(2, 'A'), makeCompany(3, 'B')];
    const totals = { A: 2, B: 1, C: 0 };
    const muts: PendingMutation[] = [
      { jobId: 'j1', kind: 'bulk-move', to: 'B', companyIds: [1] },
      { jobId: 'j2', kind: 'move-all', source: 'A', target: 'C' },
    ];

    const { companies: out, totals: t } = applyOptimisticOverlay(companies, totals, muts);
    // After bulk: A:1,B:2; Move-all A->C: A:0, C:+1
    const columns = out.reduce<Record<string, number>>((acc, c) => { acc[c.column] = (acc[c.column] ?? 0) + 1; return acc; }, {});
    expect(columns).toEqual({ B: 2, C: 1 });
    expect(t).toEqual({ A: 0, B: 2, C: 1 });
  });
});


