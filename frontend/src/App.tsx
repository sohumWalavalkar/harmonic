import { useEffect, useState, useCallback } from "react";
import { Routes, Route, Navigate, Link, useLocation } from "react-router-dom";
import KanbanBoardComponent from "./components/KanbanBoard";
import { useToast } from "@/components/ui/toast";
import { ThemeProvider } from "./components/ThemeProvider";
import { ThemeToggle } from "./components/ThemeToggle";
import { getCollectionsMetadata, getCollectionsById, startBulkMoveJob, startMoveAllJob, getJobStatus, ICompany, ICollection } from "./utils/jam-api";
import { updateCompanyLabels } from "./utils/jam-api";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "./components/ui/sidebar";

// Extended company interface for kanban compatibility
interface CompanyKanbanItem extends Omit<ICompany, 'id'> {
  id: string; // Convert to string for kanban compatibility
  column: string;
  name: string; // Add name property for kanban compatibility
  [key: string]: unknown; // Add index signature for kanban compatibility
}

function App() {
  // Canonical state - App manages everything
  const [collections, setCollections] = useState<ICollection[]>([]);
  const [companies, setCompanies] = useState<CompanyKanbanItem[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>("");
  const [selectedCompanies, setSelectedCompanies] = useState<Set<number>>(new Set());
  const [selectAllColumns, setSelectAllColumns] = useState<Set<string>>(new Set());
  const [pendingOperations, setPendingOperations] = useState<Map<string, boolean>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  // Pagination state per collection
  const [offsetByCollection, setOffsetByCollection] = useState<Record<string, number>>({});
  const [totalByCollection, setTotalByCollection] = useState<Record<string, number>>({});
  const [isLoadingMoreByCollection, setIsLoadingMoreByCollection] = useState<Record<string, boolean>>({});
  const [pageByCollection, setPageByCollection] = useState<Record<string, number>>({});
  const location = useLocation();
  const toast = useToast();
  const [globalToastId, setGlobalToastId] = useState<string | null>(null);

  // Persist active job IDs across reloads so we can resume polling and keep the toast visible
  const ACTIVE_JOBS_KEY = 'jam-active-jobs';
  const loadActiveJobs = useCallback((): string[] => {
    try {
      const raw = localStorage.getItem(ACTIVE_JOBS_KEY);
      if (!raw) return [];
      const ids = JSON.parse(raw) as string[];
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  }, []);
  const saveActiveJobs = useCallback((ids: string[]) => {
    try { localStorage.setItem(ACTIVE_JOBS_KEY, JSON.stringify(Array.from(new Set(ids)))); } catch {}
  }, []);
  const addActiveJob = useCallback((id: string) => { saveActiveJobs([...loadActiveJobs(), id]); }, [loadActiveJobs, saveActiveJobs]);
  const removeActiveJob = useCallback((id: string) => { saveActiveJobs(loadActiveJobs().filter(x => x !== id)); }, [loadActiveJobs, saveActiveJobs]);

  // Show a single global saving toast when any operation is pending
  useEffect(() => {
    const hasPending = pendingOperations.size > 0;
    if (hasPending && !globalToastId) {
      const tid = toast.loading('Saving...', { id: 'global-saving' });
      setGlobalToastId(tid);
    } else if (!hasPending && globalToastId) {
      toast.dismiss(globalToastId);
      setGlobalToastId(null);
    }
  }, [pendingOperations, globalToastId, toast]);

  // Label handlers (DB-backed)
  const handleToggleFavorite = useCallback(async (companyId: string) => {
    const numericId = parseInt(companyId);
    const original = [...companies];
    // Optimistic update
    setCompanies(prev => prev.map(c => c.id === companyId ? { ...c, favorited: !c.favorited } : c));
    try {
      const updated = await updateCompanyLabels(numericId, { favorited: (original.find(c => c.id === companyId)?.favorited ? false : true) });
      // Sync exact server response
      setCompanies(prev => prev.map(c => c.id === companyId ? { ...c, favorited: updated.favorited } : c));
    } catch (e) {
      // rollback
      setCompanies(original);
      setError('Failed to update favorite');
    }
  }, [companies]);

  const handleSetLabels = useCallback(async (companyId: string, updates: { status?: string | null; engagement?: string | null; company_type?: string | null; industry?: string | null; }) => {
    const numericId = parseInt(companyId);
    const original = [...companies];
    // Optimistic
    setCompanies(prev => prev.map(c => c.id === companyId ? { ...c, ...updates } : c));
    try {
      const updated = await updateCompanyLabels(numericId, updates);
      setCompanies(prev => prev.map(c => c.id === companyId ? {
        ...c,
        favorited: updated.favorited,
        status: updated.status ?? null,
        engagement: updated.engagement ?? null,
        company_type: updated.company_type ?? null,
        industry: updated.industry ?? null,
      } : c));
    } catch (e) {
      setCompanies(original);
      setError('Failed to update labels');
    }
  }, [companies]);

  // Undo functionality
  interface UndoEntry {
    id: string;
    companies: CompanyKanbanItem[];
    selectedCompanies: Set<number>;
    operation: 'move' | 'bulk-move';
    description: string;
    timestamp: Date;
  }
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery), 400);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Load collections once on mount
  useEffect(() => {
    const loadCollections = async () => {
      try {
        setLoading(true);
        const collectionsResponse = await getCollectionsMetadata();
        setCollections(collectionsResponse);
      } catch (error) {
        console.error("Error loading collections:", error);
        setError("Failed to load data");
      } finally {
        setLoading(false);
      }
    };
    loadCollections();
  }, []);

  // On mount, resume polling for any active jobs persisted in localStorage and keep the global toast visible
  useEffect(() => {
    const active = loadActiveJobs();
    if (active.length === 0) return;

    // Ensure the saving toast is visible via pending operation entries
    setPendingOperations(prev => {
      const next = new Map(prev);
      active.forEach(id => next.set(`resume-${id}`, true));
      return next;
    });

    let cancelled = false;
    (async () => {
      let ids = loadActiveJobs();
      while (!cancelled && ids.length > 0) {
        try {
          const statuses = await Promise.all(ids.map(id => getJobStatus(id).catch(() => null)));
          const valid = statuses.filter(Boolean) as Array<Awaited<ReturnType<typeof getJobStatus>>>;
          const total = valid.reduce((acc, s) => acc + (typeof s.total === 'number' ? s.total : 0), 0);
          const progress = valid.reduce((acc, s) => acc + (typeof s.progress === 'number' ? s.progress : 0), 0);
          const desc = total > 0 ? `Moving ${Math.min(progress, total)}/${total}...` : 'Moving...';
          const tid = globalToastId || 'global-saving';
          toast.update(tid, { status: 'loading', description: desc });

          // Remove finished/failed jobs
          const remaining = ids.filter((_, idx) => {
            const st = statuses[idx] as any;
            return st && st.status !== 'completed' && st.status !== 'failed';
          });
          if (remaining.length !== ids.length) {
            const finished = ids.filter((_, idx) => {
              const st = statuses[idx] as any;
              return !st || st.status === 'completed' || st.status === 'failed';
            });
            finished.forEach(id => {
              removeActiveJob(id);
              setPendingOperations(prev => { const next = new Map(prev); next.delete(`resume-${id}`); return next; });
            });
          }
          ids = loadActiveJobs();
        } catch {
          // Ignore transient errors; continue polling
        }
        await new Promise(r => setTimeout(r, 800));
      }
    })();

    return () => { cancelled = true; };
  }, [loadActiveJobs, removeActiveJob, toast, globalToastId]);

  // Load companies per collection whenever collections or debounced search changes
  useEffect(() => {
    const abortController = new AbortController();

    const loadCompanies = async () => {
      if (collections.length === 0) return;
      const showGlobalLoader = !initialLoadDone;
      if (showGlobalLoader) setLoading(true);
      try {
        const pageSize = 25;
        const responses = await Promise.all(
          collections.map(async (collection) => {
            try {
              const res = await getCollectionsById(
                collection.id,
                0,
                pageSize,
                debouncedSearchQuery || undefined,
                abortController.signal,
              );
              return { collectionId: collection.id, res };
            } catch (e) {
              if ((e as any)?.name === 'CanceledError' || (e as any)?.code === 'ERR_CANCELED') {
                return null;
              }
              console.error(`Error loading companies for collection ${collection.collection_name}:`, e);
              return { collectionId: collection.id, res: { companies: [], total: 0 } as any };
            }
          })
        );

        const allCompanies: CompanyKanbanItem[] = [];
        const newOffsets: Record<string, number> = {};
        const newTotals: Record<string, number> = {};

        responses.forEach((entry) => {
          if (!entry) return;
          const { collectionId, res } = entry;
          const kanbanItems: CompanyKanbanItem[] = res.companies.map((company: ICompany) => ({
            ...company,
            id: company.id.toString(),
            column: collectionId,
            name: company.company_name,
          }));
          allCompanies.push(...kanbanItems);
          newOffsets[collectionId] = res.companies.length;
          newTotals[collectionId] = res.total;
        });

        setCompanies(allCompanies);
        setOffsetByCollection(newOffsets);
        setTotalByCollection(newTotals);
        setIsLoadingMoreByCollection({});
        setPageByCollection(Object.fromEntries(collections.map(c => [c.id, 1])));
        if (!initialLoadDone) setInitialLoadDone(true);
      } catch (error) {
        console.error("Error loading data:", error);
        setError("Failed to load data");
      } finally {
        if (showGlobalLoader) setLoading(false);
      }
    };

    loadCompanies();
    return () => abortController.abort();
  }, [collections, debouncedSearchQuery, initialLoadDone]);

  // derived: not currently used, but handy for future optimizations
  // const hasMoreByColumn = useMemo(() => {
  //   const map: Record<string, boolean> = {};
  //   for (const c of collections) {
  //     const loaded = offsetByCollection[c.id] ?? 0;
  //     const total = totalByCollection[c.id] ?? 0;
  //     map[c.id] = loaded < total;
  //   }
  //   return map;
  // }, [collections, offsetByCollection, totalByCollection]);

  const pageSize = 25;
  const handlePageChange = useCallback(async (columnId: string, nextPage: number) => {
    const total = totalByCollection[columnId] ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, nextPage), totalPages);
    setPageByCollection(prev => ({ ...prev, [columnId]: safePage }));

    // Ensure data for the target page is loaded: compute needed offset
    const needed = safePage * pageSize;
    const loaded = offsetByCollection[columnId] ?? 0;
    if (loaded >= needed) return;
    if (isLoadingMoreByCollection[columnId]) return;

    setIsLoadingMoreByCollection(prev => ({ ...prev, [columnId]: true }));
    try {
      const res = await getCollectionsById(columnId, loaded, needed - loaded, searchQuery || undefined);
      const newItems: CompanyKanbanItem[] = res.companies.map(company => ({
        ...company,
        id: company.id.toString(),
        column: columnId,
        name: company.company_name,
      }));
      setCompanies(prev => [...prev, ...newItems]);
      setOffsetByCollection(prev => ({ ...prev, [columnId]: loaded + newItems.length }));
      setTotalByCollection(prev => ({ ...prev, [columnId]: res.total }));
    } catch (e) {
      console.error('Failed to load page companies', e);
    } finally {
      setIsLoadingMoreByCollection(prev => ({ ...prev, [columnId]: false }));
    }
  }, [offsetByCollection, totalByCollection, isLoadingMoreByCollection, searchQuery]);

  // Router handles URL <-> view; no manual sync needed

  // Handler for moving companies between collections
  const handleMoveCompany = useCallback(async (companyId: string, newCollectionId: string) => {
    const movingCompany = companies.find(c => c.id === companyId);
    const operationId = `move-${companyId}-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));
    setError(null);

    // Store original state for rollback and undo
    const originalData = [...companies];
    const originalSelection = new Set(selectedCompanies);

    // Push to undo stack before making changes
    const fromCollection = collections.find(c => c.id === movingCompany?.column);
    const toCollection = collections.find(c => c.id === newCollectionId);

    if (movingCompany && fromCollection && toCollection) {
      setUndoStack(prev => [...prev, {
        id: `undo-${Date.now()}`,
        companies: originalData,
        selectedCompanies: originalSelection,
        operation: 'move',
        description: `Moved "${movingCompany.company_name}" from "${fromCollection.collection_name}" to "${toCollection.collection_name}"`,
        timestamp: new Date()
      }]);
    }

    // Optimistic UI update
    setCompanies(prev => {
      const updated = prev.map(company =>
        company.id === companyId
          ? { ...company, column: newCollectionId }
          : company
      );
      return updated;
    });

    // Optimistically update totals (header counts)
    const originalTotals = { ...totalByCollection };
    const fromColumnId = movingCompany?.column;
    if (fromColumnId && fromColumnId !== newCollectionId) {
      setTotalByCollection(prev => ({
        ...prev,
        [fromColumnId]: Math.max(0, (prev[fromColumnId] ?? 0) - 1),
        [newCollectionId]: (prev[newCollectionId] ?? 0) + 1,
      }));
    }

    try {
      // Start async job
      const job = await startBulkMoveJob([parseInt(companyId)], newCollectionId);
      addActiveJob(job.id);
      // Poll until completion
      while (true) {
        const status = await getJobStatus(job.id);
        const desc = typeof status.total === 'number' && status.total > 0
          ? `Moving ${Math.min(status.progress, status.total)}/${status.total}...`
          : 'Moving...';
        const tid = globalToastId || 'global-saving';
        toast.update(tid, { status: 'loading', description: desc });
        if (status.status === 'completed') break;
        if (status.status === 'failed') throw new Error(status.error_message || 'Bulk move failed');
        await new Promise(r => setTimeout(r, 500));
      }

      // Success - remove pending operation
      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
      removeActiveJob(job.id);
    } catch (error) {
      console.error(`Failed to move company:`, error);
      // Rollback on error
      setCompanies(originalData);
      setTotalByCollection(originalTotals);
      setError(`Failed to move company. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
      try { removeActiveJob((window as any).__lastJobId ?? ''); } catch {}
    }
  }, [companies, collections, selectedCompanies]);

  // Handler for moving multiple selected companies
  const handleMoveSelectedCompanies = useCallback(async (targetCollectionId: string) => {
    if (selectedCompanies.size === 0) return;

    // compute name if needed in future: const toName = collections.find(c => c.id === targetCollectionId)?.collection_name ?? targetCollectionId;
    const operationId = `bulk-move-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));
    setError(null);

    // Store original state for rollback and undo
    const originalData = [...companies];
    const originalSelection = new Set(selectedCompanies);

    // Push to undo stack before making changes
    const selectedCompanyNames = companies
      .filter(c => selectedCompanies.has(parseInt(c.id)))
      .map(c => c.company_name);
    const toCollection = collections.find(c => c.id === targetCollectionId);

    if (toCollection && selectedCompanyNames.length > 0) {
      setUndoStack(prev => [...prev, {
        id: `undo-${Date.now()}`,
        companies: originalData,
        selectedCompanies: originalSelection,
        operation: 'bulk-move',
        description: `Moved ${selectedCompanyNames.length} companies to "${toCollection.collection_name}": ${selectedCompanyNames.join(', ')}`,
        timestamp: new Date()
      }]);
    }

    // Optimistic UI update
    setCompanies(prev =>
      prev.map(company =>
        selectedCompanies.has(parseInt(company.id))
          ? { ...company, column: targetCollectionId }
          : company
      )
    );
    setSelectedCompanies(new Set());

    // Optimistically update totals per column
    const originalTotals = { ...totalByCollection };
    const countsBySource: Record<string, number> = {};
    companies.forEach(c => {
      if (selectedCompanies.has(parseInt(c.id))) {
        countsBySource[c.column] = (countsBySource[c.column] ?? 0) + 1;
      }
    });
    setTotalByCollection(prev => {
      const next = { ...prev };
      for (const [sourceId, count] of Object.entries(countsBySource)) {
        if (sourceId !== targetCollectionId) {
          next[sourceId] = Math.max(0, (next[sourceId] ?? 0) - count);
          next[targetCollectionId] = (next[targetCollectionId] ?? 0) + count;
        }
      }
      return next;
    });

    try {
      // Start async job
      const job = await startBulkMoveJob(Array.from(selectedCompanies), targetCollectionId);
      addActiveJob(job.id);
      while (true) {
        const status = await getJobStatus(job.id);
        const desc = typeof status.total === 'number' && status.total > 0
          ? `Moving ${Math.min(status.progress, status.total)}/${status.total}...`
          : 'Moving...';
        const tid = globalToastId || 'global-saving';
        toast.update(tid, { status: 'loading', description: desc });
        if (status.status === 'completed') break;
        if (status.status === 'failed') throw new Error(status.error_message || 'Bulk move failed');
        await new Promise(r => setTimeout(r, 600));
      }

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
      removeActiveJob(job.id);
    } catch (error) {
      // Rollback on error
      setCompanies(originalData);
      setSelectedCompanies(originalSelection);
      setTotalByCollection(originalTotals);
      setError(`Failed to move ${selectedCompanies.size} companies. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
      try { removeActiveJob((window as any).__lastJobId ?? ''); } catch {}
    }
  }, [companies, selectedCompanies, collections]);

  // Move-all when a whole column is selected and dragged
  const handleMoveAllFromColumn = useCallback(async (sourceColumnId: string, targetColumnId: string) => {
    if (sourceColumnId === targetColumnId) return;

    setError(null);

    // Track pending op for global saving toast
    const operationId = `move-all-${sourceColumnId}-${targetColumnId}-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));

    // Snapshot originals for rollback
    const originalCompanies = [...companies];
    const originalTotals = { ...totalByCollection };
    const originalSelected = new Set(selectedCompanies);
    const countToMove = (totalByCollection[sourceColumnId] ?? 0);

    // compute names if needed in future

    // Determine which IDs are being moved for selection cleanup
    const movedIds = new Set<number>(
      companies
        .filter(c => c.column === sourceColumnId)
        .map(c => parseInt(c.id))
    );

    // Optimistic UI: move visible items and update totals
    setCompanies(prev => prev.map(c => c.column === sourceColumnId ? { ...c, column: targetColumnId } : c));
    setTotalByCollection(prev => ({
      ...prev,
      [sourceColumnId]: 0,
      [targetColumnId]: (prev[targetColumnId] ?? 0) + countToMove,
    }));
    // Optimistically unselect moved items from selection
    setSelectedCompanies(prev => {
      const next = new Set(prev);
      movedIds.forEach(id => next.delete(id));
      return next;
    });

    try {
      const job = await startMoveAllJob(sourceColumnId, targetColumnId);
      addActiveJob(job.id);
      while (true) {
        const status = await getJobStatus(job.id);
        const desc = typeof status.total === 'number' && status.total > 0
          ? `Moving ${Math.min(status.progress, status.total)}/${status.total}...`
          : 'Moving...';
        const tid = globalToastId || 'global-saving';
        toast.update(tid, { status: 'loading', description: desc });
        if (status.status === 'completed') break;
        if (status.status === 'failed') throw new Error(status.error_message || 'Move-all failed');
        await new Promise(r => setTimeout(r, 800));
      }
      // Clear select-all flag for source
      setSelectAllColumns(prev => {
        const next = new Set(prev);
        next.delete(sourceColumnId);
        return next;
      });
      setPendingOperations(prev => {
        const next = new Map(prev);
        next.delete(operationId);
        return next;
      });
      removeActiveJob(job.id);
    } catch (e) {
      console.error('Failed to move all companies in column', e);
      setCompanies(originalCompanies);
      setTotalByCollection(originalTotals);
      setSelectedCompanies(originalSelected);
      setError('Failed to move all companies in column');
      setPendingOperations(prev => {
        const next = new Map(prev);
        next.delete(operationId);
        return next;
      });
      try { removeActiveJob((window as any).__lastJobId ?? ''); } catch {}
    }
  }, [companies, totalByCollection]);

  // Undo function
  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;

    const lastOperation = undoStack[undoStack.length - 1];

    // Restore state
    setCompanies(lastOperation.companies);
    setSelectedCompanies(lastOperation.selectedCompanies);

    // Remove from undo stack
    setUndoStack(prev => prev.slice(0, -1));

    // Show success message
    setError(null);

    // TODO: Optionally sync with backend to maintain consistency
    console.log(`Undid: ${lastOperation.description}`);
  }, [undoStack]);

  // Handler for company selection
  const handleCompanySelect = useCallback((companyId: string, checked: boolean) => {
    setSelectedCompanies(prev => {
      const newSelected = new Set(prev);
      if (checked) {
        newSelected.add(parseInt(companyId));
      } else {
        newSelected.delete(parseInt(companyId));
      }
      return newSelected;
    });
  }, []);

  // Handler for select all in a column
  const handleSelectAll = useCallback((columnId: string, checked: boolean) => {
    if (checked) {
      setSelectAllColumns(prev => new Set(prev).add(columnId));
    } else {
      setSelectAllColumns(prev => {
        const next = new Set(prev);
        next.delete(columnId);
        return next;
      });
    }

    // Also toggle visible selection for immediate UI affordance
    const columnCompanies = companies.filter(company => company.column === columnId);
    setSelectedCompanies(prev => {
      const newSelected = new Set(prev);
      columnCompanies.forEach(company => {
        const numericId = parseInt(company.id);
        if (checked) {
          newSelected.add(numericId);
        } else {
          newSelected.delete(numericId);
        }
      });
      return newSelected;
    });
  }, [companies]);

  // Clear error handler
  const handleClearError = useCallback(() => {
    setError(null);
  }, []);

  return (
    <ThemeProvider>
      <SidebarProvider>
        <div className="flex min-h-screen w-full">
          <Sidebar variant="inset">
            <SidebarHeader className="flex flex-col gap-2 p-4">
              <div className="flex items-center gap-2">
                <span className="font-bold text-lg text-orange-500">Harmonic Jam</span>
              </div>
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupLabel>Command Deck</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton asChild isActive={location.pathname.startsWith('/reports')}>
                        <Link to="/reports">Reports</Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
              <SidebarGroup>
                <SidebarGroupLabel>Pages</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton disabled>Companies</SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton disabled>Insights</SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton disabled>Settings</SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <SidebarInset>
            <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
              <SidebarTrigger className="-ml-1" />
              <div className="ml-auto flex items-center gap-2">
                {/* Undo available on both routes for now */}
                  <button
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                    </svg>
                    {undoStack.length > 0 && (
                      <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-xs">
                        {undoStack.length}
                      </span>
                    )}
                  </button>
                <ThemeToggle />
              </div>
            </header>
            <div className="flex flex-1 flex-col gap-4 p-4">
              <Routes>
                <Route path="/" element={<Navigate to="/reports" replace />} />
                <Route
                  path="/reports"
                  element={
                    <KanbanBoardComponent
                      collections={collections}
                      companies={companies}
                      searchQuery={searchQuery}
                      onSearchChange={setSearchQuery}
                      serverSearchMode={Boolean(debouncedSearchQuery)}
                      selectedCompanies={selectedCompanies}
                      pendingOperations={pendingOperations}
                      error={error}
                      loading={loading}
                      onMoveCompany={handleMoveCompany}
                      onMoveSelectedCompanies={handleMoveSelectedCompanies}
                      onCompanySelect={handleCompanySelect}
                      onSelectAll={handleSelectAll}
                      onClearError={handleClearError}
                      onToggleFavorite={handleToggleFavorite}
                      onSetLabels={handleSetLabels}
                      pageByColumn={pageByCollection}
                      pageSize={pageSize}
                      totalByColumn={totalByCollection}
                      onPageChange={handlePageChange}
                      selectAllColumns={selectAllColumns}
                      onMoveAllFromColumn={handleMoveAllFromColumn}
                    />
                  }
                />
                <Route
                  path="*"
                  element={<Navigate to="/reports" replace />}
                />
              </Routes>
            </div>
          </SidebarInset>
        </div>
      </SidebarProvider>
    </ThemeProvider>
  );
}

export default App;
