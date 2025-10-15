import { renderHook, act } from '@testing-library/react';
import { useState, useCallback } from 'react';

// Mock API functions
jest.mock('./jam-api', () => ({
  startBulkMoveJob: jest.fn(),
  getJobStatus: jest.fn(),
  getCollectionsById: jest.fn(),
}));

import { startBulkMoveJob, getJobStatus, getCollectionsById } from './jam-api';
import { applyOptimisticOverlay } from './optimistic';

// Simulate the real app's move operation logic
const useRealWorldMoveOperations = () => {
  const [companies, setCompanies] = useState([
    { id: '1', column: 'cold', company_name: 'Company A' },
    { id: '2', column: 'cold', company_name: 'Company B' },
    { id: '3', column: 'cold', company_name: 'Company C' },
    { id: '4', column: 'cold', company_name: 'Company D' },
    { id: '5', column: 'cold', company_name: 'Company E' },
  ]);

  const [totalByCollection, setTotalByCollection] = useState({
    cold: 5,
    warm: 0,
    hot: 0,
  });

  const [pendingMutations, setPendingMutations] = useState<any[]>([]);
  const [activeJobs, setActiveJobs] = useState<Set<string>>(new Set());
  const [jobCompletionPromises, setJobCompletionPromises] = useState<Map<string, Promise<void>>>(new Map());

  const addPendingMutation = useCallback((mutation: any) => {
    setPendingMutations(prev => [...prev, mutation]);
  }, []);

  const removePendingMutation = useCallback((operationId: string) => {
    setPendingMutations(prev => prev.filter(m => m.jobId !== operationId));
  }, []);

  const addActiveJob = useCallback((jobId: string) => {
    setActiveJobs(prev => new Set(prev).add(jobId));
  }, []);

  const removeActiveJob = useCallback((jobId: string) => {
    setActiveJobs(prev => {
      const next = new Set(prev);
      next.delete(jobId);
      return next;
    });
  }, []);

  const waitForJobCompletion = useCallback(async (jobId: string): Promise<void> => {
    if (jobCompletionPromises.has(jobId)) {
      return jobCompletionPromises.get(jobId)!;
    }

    const promise = (async () => {
      while (true) {
        const status = await getJobStatus(jobId);
        if (status.status === 'completed') break;
        if (status.status === 'failed') throw new Error(status.error_message || 'Job failed');
        await new Promise(r => setTimeout(r, 100));
      }
    })();

    setJobCompletionPromises(prev => new Map(prev).set(jobId, promise));

    try {
      await promise;
    } finally {
      setJobCompletionPromises(prev => {
        const next = new Map(prev);
        next.delete(jobId);
        return next;
      });
    }
  }, [jobCompletionPromises]);

  const reconcileColumns = useCallback(async (columnIds: string[]) => {
    const responses = await Promise.all(columnIds.map(async (colId) => {
      const res = await getCollectionsById(colId, 0, 25, undefined);
      return { colId, res };
    }));

    setCompanies(prev => {
      let next = prev;
      for (const { colId, res } of responses) {
        if (!res) continue;
        // Remove existing items for this column and add fresh ones
        next = next.filter(c => c.column !== colId);
        const fresh = res.companies.map((company: any) => ({
          ...company,
          id: company.id.toString(),
          column: colId,
          name: company.company_name,
        }));
        next = [...next, ...fresh];
      }
      return next;
    });

    setTotalByCollection(prev => {
      const next = { ...prev };
      for (const { colId, res } of responses) {
        if (!res) continue;
        next[colId] = res.total;
      }
      return next;
    });
  }, []);

  const handleMoveCompany = useCallback(async (companyId: string, newCollectionId: string) => {
    const operationId = `move-${companyId}-${Date.now()}`;
    const movingCompany = companies.find(c => c.id === companyId);
    const fromColumnId = movingCompany?.column;

    // Add optimistic mutation
    addPendingMutation({ jobId: operationId, kind: 'bulk-move', to: newCollectionId, companyIds: [parseInt(companyId)] });

    try {
      const job = await startBulkMoveJob([parseInt(companyId)], newCollectionId);
      addActiveJob(job.id);

      await waitForJobCompletion(job.id);

      if (fromColumnId) await reconcileColumns([fromColumnId, newCollectionId]);

      removeActiveJob(job.id);
      removePendingMutation(operationId);
    } catch (error) {
      removePendingMutation(operationId);
      throw error;
    }
  }, [companies, addPendingMutation, removePendingMutation, addActiveJob, removeActiveJob, waitForJobCompletion, reconcileColumns]);

  // Apply optimistic overlay to get current view
  const { companies: viewCompanies, totals: viewTotals } = applyOptimisticOverlay(companies, totalByCollection, pendingMutations);

  return {
    companies,
    totalByCollection,
    pendingMutations,
    activeJobs,
    jobCompletionPromises,
    viewCompanies,
    viewTotals,
    handleMoveCompany,
    reconcileColumns,
  };
};

describe('Real-World Failure Scenarios', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('The "Works for 3-4 moves then fails" Scenario', () => {
    test('should reproduce the exact failure pattern', async () => {
      const { result } = renderHook(() => useRealWorldMoveOperations());

      let jobCounter = 0;
      let reconcileCallCount = 0;

      // Mock job creation
      (startBulkMoveJob as jest.Mock).mockImplementation(() => {
        jobCounter++;
        return Promise.resolve({ id: `job-${jobCounter}` });
      });

      // Mock job status - jobs complete after 2-3 polls
      (getJobStatus as jest.Mock).mockImplementation((jobId: string) => {
        const jobNum = parseInt(jobId.split('-')[1]);
        // Simulate jobs completing at different times
        if (jobNum <= 2) return Promise.resolve({ status: 'completed' });
        if (jobNum === 3) return Promise.resolve({ status: 'processing' });
        return Promise.resolve({ status: 'completed' });
      });

      // Mock reconciliation with race condition simulation
      (getCollectionsById as jest.Mock).mockImplementation(async (colId: string) => {
        reconcileCallCount++;
        await new Promise(resolve => setTimeout(resolve, 50)); // Simulate slow reconciliation

        // Simulate different data being returned based on call count
        return {
          companies: [
            { id: 1, company_name: `Company A - Recon ${reconcileCallCount}` },
            { id: 2, company_name: `Company B - Recon ${reconcileCallCount}` },
            { id: 3, company_name: `Company C - Recon ${reconcileCallCount}` },
            { id: 4, company_name: `Company D - Recon ${reconcileCallCount}` },
            { id: 5, company_name: `Company E - Recon ${reconcileCallCount}` },
          ].filter(c => {
            // Simulate companies being in different columns based on reconciliation
            if (colId === 'cold') return reconcileCallCount <= 2;
            if (colId === 'warm') return reconcileCallCount > 2;
            return false;
          }),
          total: 5
        };
      });

      // Perform the exact sequence that causes failure
      const moves = [];

      // Move 1: Should work
      moves.push(act(async () => {
        await result.current.handleMoveCompany('1', 'warm');
      }));

      // Move 2: Should work
      moves.push(act(async () => {
        await result.current.handleMoveCompany('2', 'warm');
      }));

      // Move 3: Should work
      moves.push(act(async () => {
        await result.current.handleMoveCompany('3', 'warm');
      }));

      // Move 4: This is where it typically fails
      moves.push(act(async () => {
        await result.current.handleMoveCompany('4', 'warm');
      }));

      // Move 5: This should fail if the pattern holds
      moves.push(act(async () => {
        await result.current.handleMoveCompany('5', 'warm');
      }));

      // Wait for all moves to complete or fail
      const results = await Promise.allSettled(moves);

      // Check which moves succeeded/failed
      const successCount = results.filter(r => r.status === 'fulfilled').length;
      const failureCount = results.filter(r => r.status === 'rejected').length;

      console.log(`Success: ${successCount}, Failures: ${failureCount}`);
      console.log(`Reconciliation calls: ${reconcileCallCount}`);
      console.log(`Pending mutations: ${result.current.pendingMutations.length}`);
      console.log(`Active jobs: ${result.current.activeJobs.size}`);

      // The test passes if we can reproduce the failure pattern
      expect(successCount).toBeLessThanOrEqual(4); // Should fail after 3-4 moves
    });

    test('should identify the root cause of failures', async () => {
      const { result } = renderHook(() => useRealWorldMoveOperations());

      // Track state changes
      const stateHistory: any[] = [];

      const trackState = () => {
        stateHistory.push({
          companies: result.current.companies.length,
          pendingMutations: result.current.pendingMutations.length,
          activeJobs: result.current.activeJobs.size,
          viewCompanies: result.current.viewCompanies.length,
          totals: { ...result.current.viewTotals },
        });
      };

      (startBulkMoveJob as jest.Mock).mockResolvedValue({ id: 'job-1' });
      (getJobStatus as jest.Mock).mockResolvedValue({ status: 'completed' });
      (getCollectionsById as jest.Mock).mockResolvedValue({
        companies: [{ id: 1, company_name: 'Company A' }],
        total: 1
      });

      trackState(); // Initial state

      // Perform moves and track state after each
      for (let i = 1; i <= 5; i++) {
        trackState(); // Before move

        try {
          await act(async () => {
            await result.current.handleMoveCompany(i.toString(), 'warm');
          });
        } catch (error) {
          console.log(`Move ${i} failed:`, error);
        }

        trackState(); // After move
      }

      // Analyze state history for inconsistencies
      const inconsistencies = [];
      for (let i = 1; i < stateHistory.length; i++) {
        const prev = stateHistory[i - 1];
        const curr = stateHistory[i];

        // Check for state inconsistencies
        if (curr.pendingMutations > prev.pendingMutations + 1) {
          inconsistencies.push(`Pending mutations increased unexpectedly: ${prev.pendingMutations} -> ${curr.pendingMutations}`);
        }

        if (curr.activeJobs > prev.activeJobs + 1) {
          inconsistencies.push(`Active jobs increased unexpectedly: ${prev.activeJobs} -> ${curr.activeJobs}`);
        }

        if (curr.pendingMutations > 0 && curr.activeJobs === 0) {
          inconsistencies.push(`Pending mutations exist but no active jobs: ${curr.pendingMutations} mutations, ${curr.activeJobs} jobs`);
        }
      }

      console.log('State inconsistencies found:', inconsistencies);

      // The test passes if we can identify the root cause
      expect(inconsistencies.length).toBeGreaterThan(0);
    });
  });

  describe('Concurrent Reconciliation Race Conditions', () => {
    test('should handle multiple reconciliations of same column', async () => {
      const { result } = renderHook(() => useRealWorldMoveOperations());

      let reconcileCalls: string[] = [];
      let reconcilePromises: Promise<any>[] = [];

      (startBulkMoveJob as jest.Mock).mockResolvedValue({ id: 'job-1' });
      (getJobStatus as jest.Mock).mockResolvedValue({ status: 'completed' });

      (getCollectionsById as jest.Mock).mockImplementation(async (colId: string) => {
        reconcileCalls.push(colId);
        const promise = new Promise(resolve => {
          setTimeout(() => {
            resolve({
              companies: [{ id: 1, company_name: 'Updated Company' }],
              total: 1
            });
          }, 100);
        });
        reconcilePromises.push(promise);
        return promise;
      });

      // Start multiple reconciliations simultaneously
      const reconciliations = [
        result.current.reconcileColumns(['cold']),
        result.current.reconcileColumns(['cold']),
        result.current.reconcileColumns(['cold']),
      ];

      await act(async () => {
        await Promise.all(reconciliations);
      });

      // Should have called reconciliation multiple times
      expect(reconcileCalls.filter(c => c === 'cold')).toHaveLength(3);
    });

    test('should prevent data corruption during concurrent reconciliation', async () => {
      const { result } = renderHook(() => useRealWorldMoveOperations());

      let reconcileCount = 0;
      (getCollectionsById as jest.Mock).mockImplementation(async (colId: string) => {
        reconcileCount++;
        await new Promise(resolve => setTimeout(resolve, 50));

        // Each reconciliation returns different data
        return {
          companies: [
            { id: 1, company_name: `Company A - Recon ${reconcileCount}` },
            { id: 2, company_name: `Company B - Recon ${reconcileCount}` },
          ],
          total: 2
        };
      });

      // Start concurrent reconciliations
      const reconciliations = [
        result.current.reconcileColumns(['cold']),
        result.current.reconcileColumns(['cold']),
      ];

      await act(async () => {
        await Promise.all(reconciliations);
      });

      // Final state should be consistent
      const finalCompanies = result.current.companies;
      const coldCompanies = finalCompanies.filter(c => c.column === 'cold');

      expect(coldCompanies.length).toBe(2);
      expect(reconcileCount).toBe(2);
    });
  });

  describe('Memory Leak Detection', () => {
    test('should not accumulate pending mutations indefinitely', async () => {
      const { result } = renderHook(() => useRealWorldMoveOperations());

      (startBulkMoveJob as jest.Mock).mockResolvedValue({ id: 'job-1' });
      (getJobStatus as jest.Mock).mockResolvedValue({ status: 'completed' });
      (getCollectionsById as jest.Mock).mockResolvedValue({
        companies: [{ id: 1, company_name: 'Company A' }],
        total: 1
      });

      // Perform many moves
      for (let i = 1; i <= 10; i++) {
        await act(async () => {
          await result.current.handleMoveCompany(i.toString(), 'warm');
        });
      }

      // Should not accumulate pending mutations
      expect(result.current.pendingMutations.length).toBe(0);
      expect(result.current.activeJobs.size).toBe(0);
    });

    test('should clean up job completion promises', async () => {
      const { result } = renderHook(() => useRealWorldMoveOperations());

      (startBulkMoveJob as jest.Mock).mockResolvedValue({ id: 'job-1' });
      (getJobStatus as jest.Mock).mockResolvedValue({ status: 'completed' });
      (getCollectionsById as jest.Mock).mockResolvedValue({
        companies: [{ id: 1, company_name: 'Company A' }],
        total: 1
      });

      await act(async () => {
        await result.current.handleMoveCompany('1', 'warm');
      });

      // Job completion promises should be cleaned up
      expect(result.current.jobCompletionPromises.size).toBe(0);
    });
  });

  describe('State Consistency Validation', () => {
    test('should maintain consistent state across operations', async () => {
      const { result } = renderHook(() => useRealWorldMoveOperations());

      (startBulkMoveJob as jest.Mock).mockResolvedValue({ id: 'job-1' });
      (getJobStatus as jest.Mock).mockResolvedValue({ status: 'completed' });
      (getCollectionsById as jest.Mock).mockResolvedValue({
        companies: [{ id: 1, company_name: 'Company A' }],
        total: 1
      });

      const initialState = {
        companies: result.current.companies.length,
        totals: { ...result.current.totalByCollection },
      };

      // Perform multiple operations
      for (let i = 1; i <= 3; i++) {
        await act(async () => {
          await result.current.handleMoveCompany(i.toString(), 'warm');
        });
      }

      // State should remain consistent
      expect(result.current.pendingMutations.length).toBe(0);
      expect(result.current.activeJobs.size).toBe(0);

      // Total companies should remain the same
      const totalCompanies = Object.values(result.current.viewTotals).reduce((sum, count) => sum + count, 0);
      expect(totalCompanies).toBe(initialState.companies);
    });
  });
});
