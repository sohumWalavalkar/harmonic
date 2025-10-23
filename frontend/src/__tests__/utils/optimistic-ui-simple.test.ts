import { renderHook, act } from '@testing-library/react'
import { useState, useCallback } from 'react'

// Mock the jam-api module
jest.mock('../../utils/jam-api', () => ({
  enqueueMoveCompany: jest.fn(),
  enqueueBulkMoveCompanies: jest.fn(),
  enqueueMoveAllCompanies: jest.fn(),
  getJobStatus: jest.fn(),
}))

import { enqueueMoveCompany, enqueueBulkMoveCompanies, enqueueMoveAllCompanies, getJobStatus } from '../../utils/jam-api'

// Test utilities for optimistic UI
describe('Optimistic UI State Management', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    // Clear localStorage mock calls
    ;(localStorage.getItem as jest.Mock).mockClear()
    ;(localStorage.setItem as jest.Mock).mockClear()
  })

  describe('Sequential Job Application', () => {
    test('should apply jobs in order to get final state', () => {
      const mockCompanies = [
        { id: '123', column: 'col1', name: 'Company A' },
        { id: '456', column: 'col1', name: 'Company B' },
      ]

      const mockJobs = [
        { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' },
        { jobId: 2, companyId: 123, fromCollectionId: 'col2', toCollectionId: 'col3' },
        { jobId: 3, companyId: 0, fromCollectionId: 'col1', toCollectionId: 'col2' }, // Move-all
      ]

      // Simulate the optimistic application logic
      const applyOptimisticState = (companies: any[], jobs: any[]) => {
        return companies.map(company => {
          let finalColumn = company.column
          for (const job of jobs) {
            if (job.companyId === 0) {
              // Move-all: if this company currently lives in the job's source, shift it
              if (finalColumn === job.fromCollectionId && job.fromCollectionId !== job.toCollectionId) {
                finalColumn = job.toCollectionId
              }
            } else if (job.companyId === parseInt(company.id)) {
              // Individual move: later jobs win
              if (job.fromCollectionId !== job.toCollectionId) {
                finalColumn = job.toCollectionId
              }
            }
          }
          return finalColumn !== company.column ? { ...company, column: finalColumn } : company
        })
      }

      const result = applyOptimisticState(mockCompanies, mockJobs)

      // Company 123 should end up in col3 (final individual move wins)
      // Company 456 should end up in col2 (move-all affects it)
      expect(result[0].column).toBe('col3')
      expect(result[1].column).toBe('col2')
    })

    test('should handle totals with redirects correctly', () => {
      const mockTotals = { col1: 10, col2: 5, col3: 3 }
      const mockJobs = [
        { jobId: 1, companyId: 0, fromCollectionId: 'col1', toCollectionId: 'col2' }, // Move-all
        { jobId: 2, companyId: 123, fromCollectionId: 'col2', toCollectionId: 'col1' }, // Individual back
      ]

      // Simulate the totals calculation logic
      const calculateOptimisticTotals = (totals: Record<string, number>, jobs: any[]) => {
        const optimisticTotals: Record<string, number> = { ...totals }
        const redirect: Record<string, string> = {}

        const resolve = (col: string): string => {
          let cur = col
          const seen = new Set<string>()
          while (redirect[cur] && !seen.has(cur)) {
            seen.add(cur)
            cur = redirect[cur]
          }
          return cur
        }

        for (const job of jobs) {
          if (job.fromCollectionId === job.toCollectionId) continue
          if (job.companyId === 0) {
            // Move-all: move all count from effective source to effective target
            const from = resolve(job.fromCollectionId)
            const to = resolve(job.toCollectionId)
            if (from !== to) {
              const countToMove = optimisticTotals[from] ?? 0
              optimisticTotals[from] = 0
              optimisticTotals[to] = (optimisticTotals[to] ?? 0) + countToMove
              // Redirect future references of this source to the target
              redirect[from] = to
            }
          } else {
            // Individual move: decrement effective source, increment LITERAL target
            const from = resolve(job.fromCollectionId)
            const to = job.toCollectionId
            if (from !== to) {
              optimisticTotals[from] = Math.max(0, (optimisticTotals[from] ?? 0) - 1)
              optimisticTotals[to] = (optimisticTotals[to] ?? 0) + 1
            }
          }
        }
        return optimisticTotals
      }

      const result = calculateOptimisticTotals(mockTotals, mockJobs)

      // After move-all col1→col2: col1=0, col2=15, col3=3
      // After individual col2→col1: col1=1, col2=14, col3=3
      expect(result).toEqual({ col1: 1, col2: 14, col3: 3 })
    })
  })

  describe('Job Polling', () => {
    test('should poll job status until completion', async () => {
      const mockJob = { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' }

      // Mock job status responses
      ;(getJobStatus as jest.Mock)
        .mockResolvedValueOnce({ status: 'pending' })
        .mockResolvedValueOnce({ status: 'pending' })
        .mockResolvedValueOnce({ status: 'done' })

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState([mockJob])

        const pollJobUntilDone = useCallback(async (job: typeof mockJob) => {
          const poll = async () => {
            try {
              const status = await getJobStatus(job.jobId)
              if (status.status === 'done') {
                setPendingJobs(prev => prev.filter(j => j.jobId !== job.jobId))
                return
              }
            } catch (e) {
              // Keep polling on error
            }
            setTimeout(poll, 200)
          }
          setTimeout(poll, 200)
        }, [])

        return { pendingJobs, pollJobUntilDone }
      })

      await act(async () => {
        await result.current.pollJobUntilDone(mockJob)
        // Wait for polling to complete
        await new Promise(resolve => setTimeout(resolve, 1000))
      })

      expect(getJobStatus).toHaveBeenCalledTimes(3)
      expect(result.current.pendingJobs).toEqual([])
    })

    test('should handle job failure with rollback', async () => {
      const mockJob = { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' }
      const mockCompanies = [
        { id: '123', column: 'col2', name: 'Company A' }, // Optimistically moved
      ]

      ;(getJobStatus as jest.Mock).mockResolvedValue({ status: 'failed', error: 'Database error' })

      const { result } = renderHook(() => {
        const [companies, setCompanies] = useState(mockCompanies)
        const [pendingJobs, setPendingJobs] = useState([mockJob])

        const pollJobUntilDone = useCallback(async (job: typeof mockJob) => {
          const poll = async () => {
            try {
              const status = await getJobStatus(job.jobId)
              if (status.status === 'failed') {
                // Rollback UI
                setCompanies(prev => prev.map(c =>
                  parseInt(c.id) === job.companyId ? { ...c, column: job.fromCollectionId } : c
                ))
                setPendingJobs(prev => prev.filter(j => j.jobId !== job.jobId))
                return
              }
            } catch (e) {
              // Keep polling on error
            }
            setTimeout(poll, 200)
          }
          setTimeout(poll, 200)
        }, [])

        return { companies, pendingJobs, pollJobUntilDone }
      })

      await act(async () => {
        await result.current.pollJobUntilDone(mockJob)
        await new Promise(resolve => setTimeout(resolve, 500))
      })

      // Company should be rolled back to original column
      expect(result.current.companies[0].column).toBe('col1')
      expect(result.current.pendingJobs).toEqual([])
    })
  })

  describe('API Integration', () => {
    test('should enqueue single company move', async () => {
      const mockResponse = { job_id: 123, status: 'queued' }
      ;(enqueueMoveCompany as jest.Mock).mockResolvedValue(mockResponse)

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState([])

        const handleMoveCompany = useCallback(async (companyId: string, newCollectionId: string) => {
          const enqueueRes = await enqueueMoveCompany({
            company_id: parseInt(companyId),
            to_collection_id: newCollectionId,
          })

          const job = {
            jobId: enqueueRes.job_id,
            companyId: parseInt(companyId),
            fromCollectionId: 'col1',
            toCollectionId: newCollectionId,
          }
          setPendingJobs(prev => [...prev, job])
        }, [])

        return { pendingJobs, handleMoveCompany }
      })

      await act(async () => {
        await result.current.handleMoveCompany('123', 'col2')
      })

      expect(enqueueMoveCompany).toHaveBeenCalledWith({
        company_id: 123,
        to_collection_id: 'col2',
      })
      expect(result.current.pendingJobs).toHaveLength(1)
      expect(result.current.pendingJobs[0].jobId).toBe(123)
    })

    test('should enqueue bulk move', async () => {
      const mockResponse = { job_id: 456, status: 'queued' }
      ;(enqueueBulkMoveCompanies as jest.Mock).mockResolvedValue(mockResponse)

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState([])

        const handleBulkMove = useCallback(async (companyIds: number[], targetCollectionId: string) => {
          const enqueueRes = await enqueueBulkMoveCompanies({
            company_ids: companyIds,
            to_collection_id: targetCollectionId,
          })

          const job = {
            jobId: enqueueRes.job_id,
            companyId: companyIds[0], // Use first as representative
            fromCollectionId: 'col1',
            toCollectionId: targetCollectionId,
          }
          setPendingJobs(prev => [...prev, job])
        }, [])

        return { pendingJobs, handleBulkMove }
      })

      await act(async () => {
        await result.current.handleBulkMove([123, 456], 'col2')
      })

      expect(enqueueBulkMoveCompanies).toHaveBeenCalledWith({
        company_ids: [123, 456],
        to_collection_id: 'col2',
      })
      expect(result.current.pendingJobs).toHaveLength(1)
    })

    test('should enqueue move-all operation', async () => {
      const mockResponse = { job_id: 789, status: 'queued' }
      ;(enqueueMoveAllCompanies as jest.Mock).mockResolvedValue(mockResponse)

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState([])

        const handleMoveAll = useCallback(async (sourceColumnId: string, targetColumnId: string) => {
          const enqueueRes = await enqueueMoveAllCompanies({
            from_collection_id: sourceColumnId,
            to_collection_id: targetColumnId,
          })

          const job = {
            jobId: enqueueRes.job_id,
            companyId: 0, // 0 indicates move-all operation
            fromCollectionId: sourceColumnId,
            toCollectionId: targetColumnId,
          }
          setPendingJobs(prev => [...prev, job])
        }, [])

        return { pendingJobs, handleMoveAll }
      })

      await act(async () => {
        await result.current.handleMoveAll('col1', 'col2')
      })

      expect(enqueueMoveAllCompanies).toHaveBeenCalledWith({
        from_collection_id: 'col1',
        to_collection_id: 'col2',
      })
      expect(result.current.pendingJobs).toHaveLength(1)
      expect(result.current.pendingJobs[0].companyId).toBe(0)
    })
  })
})
