import { useEffect, useState, useCallback } from "react";
import { Routes, Route, Navigate, Link, useLocation } from "react-router-dom";
import KanbanBoardComponent from "./components/KanbanBoard";
import { useToast } from "@/components/ui/toast";
import { ThemeProvider } from "./components/ThemeProvider";
import { ThemeToggle } from "./components/ThemeToggle";
import { getCollectionsMetadata, getCollectionsById, startBulkMoveJob, startMoveAllJob, getJobStatus, ICompany, ICollection } from "./utils/jam-api";
import { applyOptimisticOverlay } from "./utils/optimistic";
// import { applyOptimisticOverlay } from "./utils/optimistic";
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
  // Hydration gates removed for desired-overlay rendering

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

  // Persist pending optimistic mutations so UI can re-apply after reload
  type PendingMutation =
    | { jobId: string; kind: 'bulk-move'; to: string; companyIds: number[] }
    | { jobId: string; kind: 'move-all'; source: string; target: string };
  const PENDING_MUTATIONS_KEY = 'jam-pending-mutations';
  const PENDING_MUTATIONS_VERSION_KEY = 'jam-pending-mutations-version';
  const collectionsVersion = useCallback(() => {
    return collections.map(c => c.id).sort().join('|');
  }, [collections]);
  const loadPendingMutations = useCallback((): PendingMutation[] => {
    try {
      const raw = localStorage.getItem(PENDING_MUTATIONS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed as PendingMutation[] : [];
    } catch { return []; }
  }, []);
  const savePendingMutations = useCallback((items: PendingMutation[]) => {
    try {
      // Cap list to avoid unbounded growth
      const capped = items.slice(-50);
      localStorage.setItem(PENDING_MUTATIONS_KEY, JSON.stringify(capped));
      localStorage.setItem(PENDING_MUTATIONS_VERSION_KEY, collectionsVersion());
    } catch {}
  }, [collectionsVersion]);
  const [pendingMutations, setPendingMutationsState] = useState<PendingMutation[]>(() => loadPendingMutations());
  const addPendingMutation = useCallback((m: PendingMutation) => {
    setPendingMutationsState(prev => {
      const next = [...prev, m];
      savePendingMutations(next);
      return next;
    });
  }, [savePendingMutations]);
  const removePendingMutation = useCallback((jobId: string) => {
    setPendingMutationsState(prev => {
      const next = prev.filter(m => m.jobId !== jobId);
      savePendingMutations(next);
      return next;
    });
  }, [savePendingMutations]);
  const removePendingMutationsByKind = useCallback((predicate: (m: PendingMutation) => boolean) => {
    setPendingMutationsState(prev => {
      const next = prev.filter(m => !predicate(m));
      savePendingMutations(next);
      return next;
    });
  }, [savePendingMutations]);

  // Track whether we've re-applied optimistic overlay after initial load
  // Overlay reapplies on every render via derived view

  // Sanitize pending mutations against current collections (drop invalid targets/sources)
  const sanitizePendingMutations = useCallback((muts: PendingMutation[]): PendingMutation[] => {
    const validColumns = new Set(collections.map(c => c.id));
    return muts.filter(m => (
      (m.kind === 'bulk-move' && validColumns.has(m.to)) ||
      (m.kind === 'move-all' && validColumns.has(m.source) && validColumns.has(m.target))
    ));
  }, [collections]);

  // If collections UUIDs changed (seed/reset), clear overlay both in storage and state
  useEffect(() => {
    // Only check version after collections have loaded to avoid clearing on first paint
    if (collections.length === 0) return;
    const storedVersion = localStorage.getItem(PENDING_MUTATIONS_VERSION_KEY);
    const currentVersion = collectionsVersion();
    if (storedVersion && storedVersion !== currentVersion) {
      setPendingMutationsState([]);
      savePendingMutations([]);
    }
  }, [collections, collectionsVersion, savePendingMutations]);

  // Reconcile helper: refresh specified columns from server and update companies/totals
  const reconcileColumns = useCallback(async (columnIds: string[]) => {
    try {
      const unique = Array.from(new Set(columnIds));
      const pageSizeLocal = 25;
      const responses = await Promise.all(unique.map(async (colId) => {
        try {
          const res = await getCollectionsById(colId, 0, pageSizeLocal, debouncedSearchQuery || undefined);
          return { colId, res };
        } catch (e) {
          return { colId, res: null as any };
        }
      }));
      setCompanies(prev => {
        let next = prev;
        for (const { colId, res } of responses) {
          if (!res) continue;
          // Remove existing items for this column and add fresh ones
          next = next.filter(c => c.column !== colId);
          const fresh: CompanyKanbanItem[] = res.companies.map((company: ICompany) => ({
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
      setOffsetByCollection(prev => {
        const next = { ...prev };
        for (const { colId, res } of responses) {
          if (!res) continue;
          next[colId] = res.companies.length;
        }
        return next;
      });
    } catch (e) {
      // best-effort; ignore
    }
  }, [debouncedSearchQuery]);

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

  // Desired-overlay rendering removes hydration gating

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

  // Derive current view from desired overlay. This ensures the UI always shows the final desired state.
  const desiredMuts = collections.length === 0 ? pendingMutations : sanitizePendingMutations(pendingMutations);
  const { companies: viewCompanies, totals: viewTotals } = applyOptimisticOverlay(companies, totalByCollection, desiredMuts);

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

  // Handler for moving companies between collections (desired state first)
  const handleMoveCompany = useCallback(async (companyId: string, newCollectionId: string) => {
    const movingCompany = companies.find(c => c.id === companyId);
    const operationId = `move-${companyId}-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));
    setError(null);

    // Store original state for undo only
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

    // Desired overlay immediately reflects final state
    const fromColumnId = movingCompany?.column;
    addPendingMutation({ jobId: operationId, kind: 'bulk-move', to: newCollectionId, companyIds: [parseInt(companyId)] });

    try {
      // Start async job
      const job = await startBulkMoveJob([parseInt(companyId)], newCollectionId);
      addActiveJob(job.id);
      // Job started, overlay already added tied to operationId (not job.id)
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

      // Reconcile first so base data reflects server truth (overlay already shows this)
      if (fromColumnId) await reconcileColumns([fromColumnId, newCollectionId]);
      // Then remove overlay (no visual change since base now matches overlay)
      removeActiveJob(job.id);
      removePendingMutation(operationId);
      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    } catch (error) {
      console.error(`Failed to move company:`, error);
      setError(`Failed to move company. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
      removePendingMutation(operationId);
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

    // Desired overlay: reflect final UI immediately
    const countsBySource: Record<string, number> = {};
    companies.forEach(c => {
      if (selectedCompanies.has(parseInt(c.id))) {
        countsBySource[c.column] = (countsBySource[c.column] ?? 0) + 1;
      }
    });
    addPendingMutation({ jobId: operationId, kind: 'bulk-move', to: targetCollectionId, companyIds: Array.from(selectedCompanies) });
    setSelectedCompanies(new Set());

    try {
      // Start async job
      const job = await startBulkMoveJob(Array.from(selectedCompanies), targetCollectionId);
      addActiveJob(job.id);
      // Overlay already added above with operationId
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

      // Reconcile all involved columns first
      const affectedSources = Object.keys(countsBySource);
      await reconcileColumns([...affectedSources, targetCollectionId]);
      // Then remove overlay (no visual change since base now matches overlay)
      removeActiveJob(job.id);
      removePendingMutation(operationId);
      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    } catch (error) {
      setSelectedCompanies(originalSelection);
      setError(`Failed to move ${selectedCompanies.size} companies. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
      removePendingMutation(operationId);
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

    // compute names if needed in future

    // Determine which IDs are being moved for selection cleanup
    const movedIds = new Set<number>(
      companies
        .filter(c => c.column === sourceColumnId)
        .map(c => parseInt(c.id))
    );

    // Desired overlay: reflect final UI immediately
    addPendingMutation({ jobId: operationId, kind: 'move-all', source: sourceColumnId, target: targetColumnId });
    // Unselect moved items from selection
    setSelectedCompanies(prev => {
      const next = new Set(prev);
      movedIds.forEach(id => next.delete(id));
      return next;
    });

    try {
      const job = await startMoveAllJob(sourceColumnId, targetColumnId);
      addActiveJob(job.id);
      // Overlay already added above with operationId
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
      // Reconcile first so base data matches overlay
      await reconcileColumns([sourceColumnId, targetColumnId]);
      // Then remove overlay (no visual change since base now matches)
      removeActiveJob(job.id);
      removePendingMutation(operationId);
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
      removePendingMutationsByKind(m => m.kind === 'move-all' && m.source === sourceColumnId && m.target === targetColumnId);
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
                      companies={viewCompanies}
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
                      totalByColumn={viewTotals}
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
