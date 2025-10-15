import { applyOptimisticOverlay, PendingMutation, CompanyLike } from './optimistic';

// Test utilities
function makeCompany(id: number, column: string, name = `C${id}`): CompanyLike {
  return { id: id.toString(), column, company_name: name };
}

describe('Optimistic Overlay Failure Scenarios', () => {
  describe('1. Pending Mutations Accumulation', () => {
    test('should handle many pending mutations without performance degradation', () => {
      const companies = Array.from({ length: 100 }, (_, i) => makeCompany(i + 1, 'cold'));
      const totals = { cold: 100, warm: 0, hot: 0 };

      // Create many pending mutations
      const mutations: PendingMutation[] = Array.from({ length: 50 }, (_, i) => ({
        jobId: `job-${i}`,
        kind: 'bulk-move',
        to: 'warm',
        companyIds: [i + 1]
      }));

      const startTime = performance.now();
      const result = applyOptimisticOverlay(companies, totals, mutations);
      const endTime = performance.now();

      // Should complete in reasonable time (less than 100ms)
      expect(endTime - startTime).toBeLessThan(100);

      // Should handle all mutations correctly
      expect(result.companies.filter(c => c.column === 'warm')).toHaveLength(50);
      expect(result.totals.warm).toBe(50);
      expect(result.totals.cold).toBe(50);
    });

    test('should handle duplicate company IDs in different mutations', () => {
      const companies = [makeCompany(1, 'cold'), makeCompany(2, 'cold')];
      const totals = { cold: 2, warm: 0 };

      // Two mutations trying to move the same company
      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [1] },
        { jobId: 'job-2', kind: 'bulk-move', to: 'hot', companyIds: [1] },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // Should handle the last mutation (company 1 should be in 'hot')
      expect(result.companies.find(c => c.id === '1')?.column).toBe('hot');
      expect(result.totals.hot).toBe(1);
      expect(result.totals.warm).toBe(0);
      expect(result.totals.cold).toBe(1);
    });
  });

  describe('2. Move-All vs Bulk-Move Conflicts', () => {
    test('should handle move-all after bulk-move on same column', () => {
      const companies = [
        makeCompany(1, 'cold'),
        makeCompany(2, 'cold'),
        makeCompany(3, 'cold'),
        makeCompany(4, 'warm')
      ];
      const totals = { cold: 3, warm: 1, hot: 0 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [1, 2] },
        { jobId: 'job-2', kind: 'move-all', source: 'cold', target: 'hot' },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // After bulk-move: cold=1, warm=3, hot=0
      // After move-all: cold=0, warm=3, hot=1
      expect(result.totals.cold).toBe(0);
      expect(result.totals.warm).toBe(3);
      expect(result.totals.hot).toBe(1);

      // Company 3 should be in hot (moved by move-all)
      expect(result.companies.find(c => c.id === '3')?.column).toBe('hot');
    });

    test('should handle bulk-move after move-all on same column', () => {
      const companies = [
        makeCompany(1, 'cold'),
        makeCompany(2, 'cold'),
        makeCompany(3, 'warm')
      ];
      const totals = { cold: 2, warm: 1, hot: 0 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'move-all', source: 'cold', target: 'hot' },
        { jobId: 'job-2', kind: 'bulk-move', to: 'warm', companyIds: [1] },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // After move-all: cold=0, warm=1, hot=2
      // After bulk-move: cold=0, warm=2, hot=1
      expect(result.totals.cold).toBe(0);
      expect(result.totals.warm).toBe(2);
      expect(result.totals.hot).toBe(1);
    });
  });

  describe('3. Invalid Column References', () => {
    test('should handle mutations with invalid target columns', () => {
      const companies = [makeCompany(1, 'cold')];
      const totals = { cold: 1, warm: 0 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'nonexistent', companyIds: [1] },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // The optimistic overlay actually moves the company to the target column
      // even if it's invalid - this is expected behavior
      expect(result.companies.find(c => c.id === '1')?.column).toBe('nonexistent');
      expect(result.totals.cold).toBe(0);
      expect(result.totals.nonexistent).toBe(1);
    });

    test('should handle move-all with invalid source column', () => {
      const companies = [makeCompany(1, 'cold')];
      const totals = { cold: 1, warm: 0 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'move-all', source: 'nonexistent', target: 'warm' },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // Should not crash, totals should remain unchanged
      expect(result.totals.cold).toBe(1);
      expect(result.totals.warm).toBe(0);
    });
  });

  describe('4. Edge Cases', () => {
    test('should handle empty company lists', () => {
      const companies: CompanyLike[] = [];
      const totals = { cold: 0, warm: 0 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [1] },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      expect(result.companies).toHaveLength(0);
      expect(result.totals.cold).toBe(0);
      expect(result.totals.warm).toBe(0);
    });

    test('should handle mutations with empty company IDs', () => {
      const companies = [makeCompany(1, 'cold')];
      const totals = { cold: 1, warm: 0 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [] },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // Should not change anything
      expect(result.companies.find(c => c.id === '1')?.column).toBe('cold');
      expect(result.totals.cold).toBe(1);
      expect(result.totals.warm).toBe(0);
    });

    test('should handle negative totals gracefully', () => {
      const companies = [makeCompany(1, 'cold')];
      const totals = { cold: 0, warm: 0 }; // Already at 0

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [1] },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // Should not go negative
      expect(result.totals.cold).toBe(0);
      expect(result.totals.warm).toBe(1);
    });
  });

  describe('5. Performance Under Load', () => {
    test('should handle large datasets efficiently', () => {
      const companies = Array.from({ length: 1000 }, (_, i) => makeCompany(i + 1, 'cold'));
      const totals = { cold: 1000, warm: 0, hot: 0 };

      // Many mutations affecting different companies
      const mutations: PendingMutation[] = Array.from({ length: 100 }, (_, i) => ({
        jobId: `job-${i}`,
        kind: 'bulk-move',
        to: i % 2 === 0 ? 'warm' : 'hot',
        companyIds: [i + 1]
      }));

      const startTime = performance.now();
      const result = applyOptimisticOverlay(companies, totals, mutations);
      const endTime = performance.now();

      // Should complete in reasonable time
      expect(endTime - startTime).toBeLessThan(200);

      // Should distribute companies correctly
      const warmCount = result.companies.filter(c => c.column === 'warm').length;
      const hotCount = result.companies.filter(c => c.column === 'hot').length;
      const coldCount = result.companies.filter(c => c.column === 'cold').length;

      expect(warmCount + hotCount + coldCount).toBe(1000);
    });

    test('should handle rapid mutation updates', () => {
      const companies = [makeCompany(1, 'cold'), makeCompany(2, 'cold')];
      const totals = { cold: 2, warm: 0, hot: 0 };

      // Simulate rapid updates by applying mutations in sequence
      let currentCompanies = companies;
      let currentTotals: Record<string, number> = totals;

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [1] },
        { jobId: 'job-2', kind: 'bulk-move', to: 'hot', companyIds: [2] },
        { jobId: 'job-3', kind: 'bulk-move', to: 'warm', companyIds: [1] }, // Move back
      ];

      for (const mutation of mutations) {
        const result = applyOptimisticOverlay(currentCompanies, currentTotals, [mutation]);
        currentCompanies = result.companies;
        currentTotals = result.totals;
      }

      // Final state should be consistent
      expect(currentTotals.cold).toBe(0);
      expect(currentTotals.warm).toBe(1);
      expect(currentTotals.hot).toBe(1);
    });
  });

  describe('6. State Consistency', () => {
    test('should maintain consistent state across multiple operations', () => {
      const companies = [
        makeCompany(1, 'cold'),
        makeCompany(2, 'cold'),
        makeCompany(3, 'warm'),
        makeCompany(4, 'hot')
      ];
      const totals = { cold: 2, warm: 1, hot: 1 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [1] },
        { jobId: 'job-2', kind: 'bulk-move', to: 'hot', companyIds: [2] },
        { jobId: 'job-3', kind: 'move-all', source: 'warm', target: 'cold' },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // Verify company positions match totals
      const coldCompanies = result.companies.filter(c => c.column === 'cold');
      const warmCompanies = result.companies.filter(c => c.column === 'warm');
      const hotCompanies = result.companies.filter(c => c.column === 'hot');

      expect(coldCompanies.length).toBe(result.totals.cold);
      expect(warmCompanies.length).toBe(result.totals.warm);
      expect(hotCompanies.length).toBe(result.totals.hot);
    });

    test('should handle circular moves gracefully', () => {
      const companies = [makeCompany(1, 'cold'), makeCompany(2, 'warm')];
      const totals = { cold: 1, warm: 1, hot: 0 };

      const mutations: PendingMutation[] = [
        { jobId: 'job-1', kind: 'bulk-move', to: 'warm', companyIds: [1] },
        { jobId: 'job-2', kind: 'bulk-move', to: 'cold', companyIds: [2] },
      ];

      const result = applyOptimisticOverlay(companies, totals, mutations);

      // Should handle circular moves correctly
      expect(result.companies.find(c => c.id === '1')?.column).toBe('warm');
      expect(result.companies.find(c => c.id === '2')?.column).toBe('cold');
      expect(result.totals.cold).toBe(1);
      expect(result.totals.warm).toBe(1);
    });
  });
});
