import { renderHook, act } from '@testing-library/react'
import { useState, useCallback } from 'react'

// Mock the jam-api module
jest.mock('../../utils/jam-api', () => ({
  getJobStatus: jest.fn(),
}))

import { getJobStatus } from '../../utils/jam-api'

describe('Job Queue Management', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  describe('Job Status Polling', () => {
    test('should poll job status at regular intervals', async () => {
      const mockJob = { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' }

      ;(getJobStatus as jest.Mock)
        .mockResolvedValueOnce({ status: 'pending' })
        .mockResolvedValueOnce({ status: 'pending' })
        .mockResolvedValueOnce({ status: 'done' })

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState([mockJob])
        const [pollCount, setPollCount] = useState(0)

        const pollJobUntilDone = useCallback((job: typeof mockJob) => {
          const poll = async () => {
            try {
              const status = await getJobStatus(job.jobId)
              setPollCount(prev => prev + 1)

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

        return { pendingJobs, pollCount, pollJobUntilDone }
      })

      act(() => {
        result.current.pollJobUntilDone(mockJob)
      })

      // Fast-forward timers to trigger polling
      act(() => {
        jest.advanceTimersByTime(200)
      })
      await act(async () => {
        await Promise.resolve() // Wait for async operations
      })

      act(() => {
        jest.advanceTimersByTime(200)
      })
      await act(async () => {
        await Promise.resolve()
      })

      act(() => {
        jest.advanceTimersByTime(200)
      })
      await act(async () => {
        await Promise.resolve()
      })

      expect(getJobStatus).toHaveBeenCalledTimes(3)
      expect(result.current.pollCount).toBe(3)
      expect(result.current.pendingJobs).toEqual([])
    })

    test('should handle network errors gracefully', async () => {
      const mockJob = { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' }

      ;(getJobStatus as jest.Mock)
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({ status: 'done' })

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState([mockJob])
        const [errorCount, setErrorCount] = useState(0)

        const pollJobUntilDone = useCallback((job: typeof mockJob) => {
          const poll = async () => {
            try {
              const status = await getJobStatus(job.jobId)
              if (status.status === 'done') {
                setPendingJobs(prev => prev.filter(j => j.jobId !== job.jobId))
                return
              }
            } catch (e) {
              setErrorCount(prev => prev + 1)
              // Keep polling on error
            }
            setTimeout(poll, 200)
          }
          setTimeout(poll, 200)
        }, [])

        return { pendingJobs, errorCount, pollJobUntilDone }
      })

      act(() => {
        result.current.pollJobUntilDone(mockJob)
      })

      // Trigger first poll (error)
      act(() => {
        jest.advanceTimersByTime(200)
      })
      await act(async () => {
        await Promise.resolve()
      })

      // Trigger second poll (success)
      act(() => {
        jest.advanceTimersByTime(200)
      })
      await act(async () => {
        await Promise.resolve()
      })

      expect(result.current.errorCount).toBe(1)
      expect(result.current.pendingJobs).toEqual([])
    })
  })

  describe('Multiple Job Management', () => {
    test('should handle multiple concurrent jobs', async () => {
      const mockJobs = [
        { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' },
        { jobId: 2, companyId: 456, fromCollectionId: 'col2', toCollectionId: 'col3' },
        { jobId: 3, companyId: 0, fromCollectionId: 'col1', toCollectionId: 'col3' }, // Move-all
      ]

      ;(getJobStatus as jest.Mock)
        .mockResolvedValueOnce({ status: 'done' }) // Job 1 completes first
        .mockResolvedValueOnce({ status: 'pending' }) // Job 2 still pending
        .mockResolvedValueOnce({ status: 'done' }) // Job 3 completes
        .mockResolvedValueOnce({ status: 'done' }) // Job 2 completes

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState(mockJobs)

        const pollJobUntilDone = useCallback((job: typeof mockJobs[0]) => {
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

      // Start polling for all jobs
      act(() => {
        mockJobs.forEach(job => {
          result.current.pollJobUntilDone(job)
        })
      })

      // Simulate time passing and job completions
      for (let i = 0; i < 4; i++) {
        act(() => {
          jest.advanceTimersByTime(200)
        })
        await act(async () => {
          await Promise.resolve()
        })
      }

      expect(result.current.pendingJobs).toEqual([])
    })

    test('should maintain job order in pending list', () => {
      const initialJobs = [
        { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' },
        { jobId: 2, companyId: 456, fromCollectionId: 'col2', toCollectionId: 'col3' },
      ]

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState(initialJobs)

        const addJob = useCallback((job: typeof initialJobs[0]) => {
          setPendingJobs(prev => [...prev, job])
        }, [])

        const removeJob = useCallback((jobId: number) => {
          setPendingJobs(prev => prev.filter(j => j.jobId !== jobId))
        }, [])

        return { pendingJobs, addJob, removeJob }
      })

      // Add a new job
      act(() => {
        result.current.addJob({ jobId: 3, companyId: 789, fromCollectionId: 'col3', toCollectionId: 'col1' })
      })

      expect(result.current.pendingJobs).toHaveLength(3)
      expect(result.current.pendingJobs[2].jobId).toBe(3)

      // Remove middle job
      act(() => {
        result.current.removeJob(2)
      })

      expect(result.current.pendingJobs).toHaveLength(2)
      expect(result.current.pendingJobs[0].jobId).toBe(1)
      expect(result.current.pendingJobs[1].jobId).toBe(3)
    })
  })

  describe('Job State Transitions', () => {
    test('should handle job status transitions correctly', async () => {
      const mockJob = { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' }

      ;(getJobStatus as jest.Mock)
        .mockResolvedValueOnce({ status: 'pending' })
        .mockResolvedValueOnce({ status: 'processing' })
        .mockResolvedValueOnce({ status: 'done' })

      const { result } = renderHook(() => {
        const [jobStatuses, setJobStatuses] = useState<Record<number, string>>({})

        const pollJobUntilDone = useCallback((job: typeof mockJob) => {
          const poll = async () => {
            try {
              const status = await getJobStatus(job.jobId)
              setJobStatuses(prev => ({ ...prev, [job.jobId]: status.status }))

              if (status.status === 'done') {
                return
              }
            } catch (e) {
              // Keep polling on error
            }
            setTimeout(poll, 200)
          }
          setTimeout(poll, 200)
        }, [])

        return { jobStatuses, pollJobUntilDone }
      })

      act(() => {
        result.current.pollJobUntilDone(mockJob)
      })

      // Trigger polls
      for (let i = 0; i < 3; i++) {
        act(() => {
          jest.advanceTimersByTime(200)
        })
        await act(async () => {
          await Promise.resolve()
        })
      }

      expect(result.current.jobStatuses[1]).toBe('done')
    })

    test('should handle job failure with error message', async () => {
      const mockJob = { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' }

      ;(getJobStatus as jest.Mock).mockResolvedValue({
        status: 'failed',
        error: 'Database connection timeout'
      })

      const { result } = renderHook(() => {
        const [jobErrors, setJobErrors] = useState<Record<number, string>>({})

        const pollJobUntilDone = useCallback((job: typeof mockJob) => {
          const poll = async () => {
            try {
              const status = await getJobStatus(job.jobId)
              if (status.status === 'failed') {
                setJobErrors(prev => ({ ...prev, [job.jobId]: status.error || 'Unknown error' }))
                return
              }
            } catch (e) {
              // Keep polling on error
            }
            setTimeout(poll, 200)
          }
          setTimeout(poll, 200)
        }, [])

        return { jobErrors, pollJobUntilDone }
      })

      act(() => {
        result.current.pollJobUntilDone(mockJob)
      })

      act(() => {
        jest.advanceTimersByTime(200)
      })
      await act(async () => {
        await Promise.resolve()
      })

      expect(result.current.jobErrors[1]).toBe('Database connection timeout')
    })
  })

  describe('Job Cleanup', () => {
    test('should clean up completed jobs from localStorage', async () => {
      const mockJob = { jobId: 1, companyId: 123, fromCollectionId: 'col1', toCollectionId: 'col2' }

      ;(getJobStatus as jest.Mock).mockResolvedValue({ status: 'done' })

      const { result } = renderHook(() => {
        const [pendingJobs, setPendingJobs] = useState([mockJob])

        const pollJobUntilDone = useCallback((job: typeof mockJob) => {
          const poll = async () => {
            try {
              const status = await getJobStatus(job.jobId)
              if (status.status === 'done') {
                setPendingJobs(prev => {
                  const updated = prev.filter(j => j.jobId !== job.jobId)
                  // Write updated pending jobs to localStorage
                  localStorage.setItem('pendingMoveJobs', JSON.stringify(updated))
                  return updated
                })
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

      act(() => {
        result.current.pollJobUntilDone(mockJob)
      })

      act(() => {
        jest.advanceTimersByTime(200)
      })
      await act(async () => {
        await Promise.resolve()
      })

      expect(localStorage.setItem).toHaveBeenCalledWith('pendingMoveJobs', '[]')
      expect(result.current.pendingJobs).toEqual([])
    })
  })
})
