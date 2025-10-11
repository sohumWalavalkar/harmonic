import { useCallback, useState, useMemo, useEffect, useRef } from "react";
import {
  KanbanBoard,
  KanbanCard,
  KanbanCards,
  KanbanHeader,
  KanbanProvider,
  DragEndEvent,
} from "@/components/ui/shadcn-io/kanban";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Activity, Hexagon, Factory, Filter as FilterIcon, Star } from "lucide-react";
import { ICollection } from "../utils/jam-api";
// Label option sets
const STATUS_OPTIONS = [
  { value: "contacted", label: "Contacted", color: "bg-blue-100 text-blue-800", dot: "bg-blue-500", icon: "text-blue-500" },
  { value: "responded", label: "Responded", color: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500", icon: "text-emerald-500" },
  { value: "meeting-scheduled", label: "Meeting Scheduled", color: "bg-violet-100 text-violet-800", dot: "bg-violet-500", icon: "text-violet-500" },
  { value: "in-progress", label: "In Progress", color: "bg-amber-100 text-amber-800", dot: "bg-amber-500", icon: "text-amber-500" },
  { value: "on-hold", label: "On Hold", color: "bg-orange-100 text-orange-800", dot: "bg-orange-500", icon: "text-orange-500" },
  { value: "closed", label: "Closed", color: "bg-gray-100 text-gray-800", dot: "bg-gray-400", icon: "text-gray-400" },
] as const;
const getStatusMeta = (status: string | null | undefined) => STATUS_OPTIONS.find(o => o.value === status);
const ENGAGEMENT_OPTIONS = [
  { value: "hot-lead", label: "Hot Lead", color: "bg-red-100 text-red-800", dot: "bg-red-500", icon: "text-red-500" },
  { value: "warm-lead", label: "Warm Lead", color: "bg-orange-100 text-orange-800", dot: "bg-orange-500", icon: "text-orange-500" },
  { value: "cold-lead", label: "Cold Lead", color: "bg-blue-100 text-blue-800", dot: "bg-blue-500", icon: "text-blue-500" },
  { value: "follow-up", label: "Follow Up", color: "bg-yellow-100 text-yellow-800", dot: "bg-yellow-500", icon: "text-yellow-500" },
] as const;
const COMPANY_TYPE_OPTIONS = [
  { value: "startup", label: "Startup", color: "bg-green-100 text-green-800", dot: "bg-green-500", icon: "text-green-500" },
  { value: "enterprise", label: "Enterprise", color: "bg-blue-100 text-blue-800", dot: "bg-blue-500", icon: "text-blue-500" },
  { value: "sme", label: "SME", color: "bg-purple-100 text-purple-800", dot: "bg-purple-500", icon: "text-purple-500" },
  { value: "nonprofit", label: "Nonprofit", color: "bg-pink-100 text-pink-800", dot: "bg-pink-500", icon: "text-pink-500" },
] as const;
const INDUSTRY_OPTIONS = [
  { value: "tech", label: "Tech", color: "bg-indigo-100 text-indigo-800", dot: "bg-indigo-500", icon: "text-indigo-500" },
  { value: "finance", label: "Finance", color: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500", icon: "text-emerald-500" },
  { value: "healthcare", label: "Healthcare", color: "bg-teal-100 text-teal-800", dot: "bg-teal-500", icon: "text-teal-500" },
  { value: "retail", label: "Retail", color: "bg-rose-100 text-rose-800", dot: "bg-rose-500", icon: "text-rose-500" },
  { value: "manufacturing", label: "Manufacturing", color: "bg-amber-100 text-amber-800", dot: "bg-amber-500", icon: "text-amber-500" },
] as const;
const getEngagementMeta = (v: string | null | undefined) => ENGAGEMENT_OPTIONS.find(o => o.value === v);
const getTypeMeta = (v: string | null | undefined) => COMPANY_TYPE_OPTIONS.find(o => o.value === v);
const getIndustryMeta = (v: string | null | undefined) => INDUSTRY_OPTIONS.find(o => o.value === v);

// Extended company interface for kanban compatibility
interface CompanyKanbanItem {
  id: string;
  column: string;
  name: string;
  company_name: string;
  liked: boolean;
  // Optional label fields that may or may not be present on each item
  favorited?: boolean;
  status?: string | null;
  engagement?: string | null;
  company_type?: string | null;
  industry?: string | null;
  [key: string]: unknown;
}

interface KanbanBoardComponentProps {
  collections: ICollection[];
  companies: CompanyKanbanItem[];
  selectedCompanies: Set<number>;
  pendingOperations: Map<string, boolean>;
  error: string | null;
  loading: boolean;
  onMoveCompany: (companyId: string, newCollectionId: string) => Promise<void>;
  onMoveSelectedCompanies: (targetCollectionId: string) => Promise<void>;
  onCompanySelect: (companyId: string, checked: boolean) => void;
  onSelectAll: (columnId: string, checked: boolean) => void;
  onClearError: () => void;
  // labels
  onToggleFavorite: (companyId: string) => void;
  onSetLabels: (companyId: string, updates: { status?: string | null; engagement?: string | null; company_type?: string | null; industry?: string | null; }) => void;
  // pagination
  pageByColumn?: Record<string, number>;
  pageSize?: number;
  totalByColumn?: Record<string, number>;
  onPageChange?: (columnId: string, page: number) => void;
  // Treat select-all as multi-select drag across entire column
  selectAllColumns?: Set<string>;
  onMoveAllFromColumn?: (sourceColumnId: string, targetColumnId: string) => Promise<void>;
  // Controlled search (when provided, component delegates search state to parent)
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  // If true, skip client-side text filtering (server already filtered results)
  serverSearchMode?: boolean;
}

const KanbanBoardComponent = ({
  collections,
  companies,
  selectedCompanies,
  pendingOperations,
  error,
  loading,
  onMoveCompany,
  onMoveSelectedCompanies,
  onCompanySelect,
  onSelectAll,
  onClearError,
  onToggleFavorite,
  onSetLabels,
  pageByColumn,
  pageSize,
  totalByColumn,
  onPageChange,
  selectAllColumns,
  onMoveAllFromColumn,
  searchQuery: controlledSearchQuery,
  onSearchChange,
  serverSearchMode: controlledServerSearchMode,
}: KanbanBoardComponentProps) => {
  const [localSearchQuery, setLocalSearchQuery] = useState("");
  const searchQuery = typeof controlledSearchQuery === 'string' ? controlledSearchQuery : localSearchQuery;
  const serverSearchMode = controlledServerSearchMode === true;
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchHintKey = useMemo(() => {
    if (typeof navigator !== 'undefined') {
      const isMac = /Mac|iPod|iPhone|iPad/.test(navigator.platform);
      return isMac ? '⌘F' : 'Ctrl F';
    }
    return '⌘F';
  }, []);
  const [filters, setFilters] = useState({
    favoritesOnly: false,
    statuses: new Set<string>(),
    engagements: new Set<string>(),
    types: new Set<string>(),
    industries: new Set<string>(),
  });
  const [lastIndexes, setLastIndexes] = useState({ status: -1, engagement: -1, type: -1, industry: -1 });
  const [isShiftPressed, setIsShiftPressed] = useState(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === 'Shift') setIsShiftPressed(true); };
    const up = (e: KeyboardEvent) => { if (e.key === 'Shift') setIsShiftPressed(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // Global, general keybinds (search, toggle menu, favorites, clear filters)
  useEffect(() => {
    function isTypingIntoField(target: EventTarget | null) {
      const el = target as HTMLElement | null;
      if (!el) return false;
      return Boolean(el.closest('input, textarea, [contenteditable="true"]'));
    }

    const handler = (e: KeyboardEvent) => {
      // Don't hijack plain typing inside fields
      if (isTypingIntoField(e.target) && !(e.metaKey || e.ctrlKey)) return;

      // Focus search: '/' or Cmd/Ctrl+F
      if ((e.key === '/' && !(e.metaKey || e.ctrlKey)) || (e.key.toLowerCase() === 'f' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        searchInputRef.current?.focus();
        // Put caret at end
        const input = searchInputRef.current as HTMLInputElement | null;
        if (input) {
          const len = input.value.length;
          input.setSelectionRange(len, len);
        }
        setShowSuggestions(searchQuery.trim().length > 0);
        return;
      }

      // Toggle filter menu: Cmd/Ctrl+K
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setFiltersOpen(prev => !prev);
        return;
      }

      // Quick toggle favorites filter: Cmd/Ctrl+Shift+F
      if (e.key.toLowerCase() === 'f' && (e.metaKey || e.ctrlKey) && e.shiftKey) {
        e.preventDefault();
        setFilters(prev => ({ ...prev, favoritesOnly: !prev.favoritesOnly }));
        return;
      }

      // Clear all filters: Cmd/Ctrl+Shift+X
      if (e.key.toLowerCase() === 'x' && (e.metaKey || e.ctrlKey) && e.shiftKey) {
        e.preventDefault();
        setFilters({
          favoritesOnly: false,
          statuses: new Set<string>(),
          engagements: new Set<string>(),
          types: new Set<string>(),
          industries: new Set<string>(),
        });
        return;
      }

      // Escape: close filter menu or clear search
      if (e.key === 'Escape') {
        if (filtersOpen) {
          setFiltersOpen(false);
          e.preventDefault();
          return;
        }
        if (searchQuery) {
          if (onSearchChange) {
            onSearchChange("");
          } else {
            setLocalSearchQuery("");
          }
          setShowSuggestions(false);
          e.preventDefault();
          return;
        }
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [filtersOpen, searchQuery]);

  function toggleOptionWithRange(
    category: 'status' | 'engagement' | 'type' | 'industry',
    options: readonly { value: string }[],
    index: number,
  ) {
    setFilters((prev) => {
      const sets: Record<string, Set<string>> = {
        status: new Set(prev.statuses),
        engagement: new Set(prev.engagements),
        type: new Set(prev.types),
        industry: new Set(prev.industries),
      };

      const set = sets[category];
      const clickedValue = options[index].value;
      const shouldCheck = !set.has(clickedValue);

      if (isShiftPressed && lastIndexes[category] !== -1) {
        const start = Math.min(lastIndexes[category], index);
        const end = Math.max(lastIndexes[category], index);
        for (let i = start; i <= end; i++) {
          const v = options[i].value;
          if (shouldCheck) set.add(v); else set.delete(v);
        }
      } else {
        if (shouldCheck) set.add(clickedValue); else set.delete(clickedValue);
      }

      const updated = {
        favoritesOnly: prev.favoritesOnly,
        statuses: category === 'status' ? set : sets.status,
        engagements: category === 'engagement' ? set : sets.engagement,
        types: category === 'type' ? set : sets.type,
        industries: category === 'industry' ? set : sets.industry,
      };
      return updated;
    });

    setLastIndexes((prev) => ({ ...prev, [category]: index }));
  }

  function selectAllIn(
    category: 'status' | 'engagement' | 'type' | 'industry',
    options: readonly { value: string }[],
  ) {
    setFilters((prev) => {
      const all = new Set(options.map((o) => o.value));
      return {
        ...prev,
        statuses: category === 'status' ? all : prev.statuses,
        engagements: category === 'engagement' ? all : prev.engagements,
        types: category === 'type' ? all : prev.types,
        industries: category === 'industry' ? all : prev.industries,
      };
    });
  }

  function clearAllIn(category: 'status' | 'engagement' | 'type' | 'industry') {
    setFilters((prev) => ({
      ...prev,
      statuses: category === 'status' ? new Set<string>() : prev.statuses,
      engagements: category === 'engagement' ? new Set<string>() : prev.engagements,
      types: category === 'type' ? new Set<string>() : prev.types,
      industries: category === 'industry' ? new Set<string>() : prev.industries,
    }));
  }

  function invertSelectionIn(
    category: 'status' | 'engagement' | 'type' | 'industry',
    options: readonly { value: string }[],
  ) {
    setFilters((prev) => {
      const current: Set<string> =
        category === 'status' ? prev.statuses :
        category === 'engagement' ? prev.engagements :
        category === 'type' ? prev.types : prev.industries;

      const inverted = new Set<string>();
      for (const o of options) {
        if (!current.has(o.value)) inverted.add(o.value);
      }

      return {
        ...prev,
        statuses: category === 'status' ? inverted : prev.statuses,
        engagements: category === 'engagement' ? inverted : prev.engagements,
        types: category === 'type' ? inverted : prev.types,
        industries: category === 'industry' ? inverted : prev.industries,
      };
    });
  }

  const clearAllFilters = useCallback(() => {
    setFilters({
      favoritesOnly: false,
      statuses: new Set<string>(),
      engagements: new Set<string>(),
      types: new Set<string>(),
      industries: new Set<string>(),
    });
  }, []);

  // Fuzzy search function
  const fuzzySearch = (query: string, text: string): boolean => {
    if (!query) return true;

    const queryLower = query.toLowerCase();
    const textLower = text.toLowerCase();

    let queryIndex = 0;
    for (let i = 0; i < textLower.length && queryIndex < queryLower.length; i++) {
      if (textLower[i] === queryLower[queryIndex]) {
        queryIndex++;
      }
    }

    return queryIndex === queryLower.length;
  };

  // Get unique company names for autocomplete suggestions
  const companyNames = useMemo(() => {
    const names = companies.map(company => company.company_name);
    return Array.from(new Set(names)).sort();
  }, [companies]);

  // Generate autocomplete suggestions
  const suggestions = useMemo(() => {
    if (!searchQuery.trim()) return [];

    const q = searchQuery.toLowerCase();

    // 1) Prefer prefix matches
    const prefixMatches = companyNames.filter((name) =>
      name.toLowerCase().startsWith(q)
    );
    if (prefixMatches.length > 0) return prefixMatches.slice(0, 5);

    // 2) Fall back to substring matches
    const includesMatches = companyNames.filter((name) =>
      name.toLowerCase().includes(q)
    );
    if (includesMatches.length > 0) return includesMatches.slice(0, 5);

    // 3) Final fallback: fuzzy subsequence
    return companyNames.filter((name) => fuzzySearch(searchQuery, name)).slice(0, 5);
  }, [searchQuery, companyNames]);

  // Filter companies based on search query
  const filteredCompanies = useMemo(() => {
    const textFiltered = serverSearchMode
      ? companies
      : (!searchQuery.trim()
        ? companies
        : companies.filter(company => fuzzySearch(searchQuery, company.company_name)));

    const hasAnyFilter =
      filters.favoritesOnly ||
      filters.statuses.size > 0 ||
      filters.engagements.size > 0 ||
      filters.types.size > 0 ||
      filters.industries.size > 0;

    if (!hasAnyFilter) return textFiltered;

    return textFiltered.filter((c) => {
      if (filters.favoritesOnly && !c.favorited) return false;
      if (filters.statuses.size > 0 && (!c.status || !filters.statuses.has(c.status))) return false;
      if (filters.engagements.size > 0 && (!c.engagement || !filters.engagements.has(c.engagement))) return false;
      if (filters.types.size > 0 && (!c.company_type || !filters.types.has(c.company_type))) return false;
      if (filters.industries.size > 0 && (!c.industry || !filters.industries.has(c.industry))) return false;
      return true;
    });
  }, [companies, searchQuery, filters]);

  // Create columns from collections
  const columns = collections.map(collection => ({
    id: collection.id,
    name: collection.collection_name,
    color: getColumnColor(collection.collection_name),
  }));

  // Handle keyboard navigation for autocomplete
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) return;

    switch (e.key) {
      case 'Tab':
        e.preventDefault();
        if (suggestions.length > 0) {
          const next = suggestions[0];
          if (onSearchChange) {
            onSearchChange(next);
          } else {
            setLocalSearchQuery(next);
          }
          setShowSuggestions(false);
        }
        break;
      case 'Escape':
        setShowSuggestions(false);
        break;
    }
  }, [showSuggestions, suggestions]);

  // Handle input change
  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (onSearchChange) {
      onSearchChange(value);
    } else {
      setLocalSearchQuery(value);
    }
    setShowSuggestions(value.trim().length > 0);
  }, [onSearchChange]);


  // Handle drag and drop - purely presentational, calls back to App
  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      return;
    }

    const activeItem = companies.find((item) => item.id.toString() === active.id);
    const overItem = companies.find((item) => item.id.toString() === over.id);

    if (!activeItem) {
      return;
    }

    // Determine target column
    const overColumn = collections.find(col => col.id === over.id);
    const targetColumn = overItem?.column ||
      overColumn?.id ||
      activeItem.column;

    // If entire column is selected, move all from that column
    if (selectAllColumns?.has(activeItem.column) && onMoveAllFromColumn) {
      await onMoveAllFromColumn(activeItem.column, targetColumn);
      return;
    }

    if (activeItem.column === targetColumn) {
      // Same column - just reorder (no API call needed for now)
      return;
    }

    // Multi-select drag: if the active card is selected and there are multiple
    // selected cards, move all selected to the target column.
    const activeIsSelected = selectedCompanies.has(parseInt(activeItem.id));
    if (activeIsSelected && selectedCompanies.size > 1) {
      await onMoveSelectedCompanies(targetColumn);
      return;
    }

    // Single-card move
    await onMoveCompany(activeItem.id, targetColumn);
  }, [companies, collections, onMoveCompany, onMoveSelectedCompanies, selectedCompanies]);

  // Get color for column based on collection name
  function getColumnColor(collectionName: string): string {
    switch (collectionName) {
      case "My List":
        return "#6B7280"; // Gray
      case "Liked Companies List":
        return "#F59E0B"; // Orange
      case "Companies to Ignore List":
        return "#EF4444"; // Red
      default:
        return "#6B7280"; // Default gray
    }
  }

  if (loading) {
    return <div className="p-4">Loading companies...</div>;
  }

  const hasPendingOperations = pendingOperations.size > 0;

  return (
    <div className="w-full">
      {/* Error Display */}
      {error && (
        <div className="mb-4 rounded-md bg-red-50 border border-red-200 p-3">
          <div className="flex">
            <div className="ml-3">
              <h3 className="text-sm font-medium text-red-800">Error</h3>
              <div className="mt-2 text-sm text-red-700">{error}</div>
              <div className="mt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onClearError}
                  className="text-red-700 border-red-300 hover:bg-red-50"
                >
                  Dismiss
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Search + Filters Bar */}
      <div className="mb-4 relative flex items-start gap-2">
        {/* Filters dropdown (left of search) */}
        <DropdownMenu open={filtersOpen} onOpenChange={setFiltersOpen}>
          <DropdownMenuTrigger asChild>
            <button
              className="shrink-0 h-9 px-1.5 ml-3 inline-flex items-center gap-2 bg-transparent border-0 text-sm text-muted-foreground hover:text-foreground focus:outline-none"
            >
              <FilterIcon className="h-4 w-4" />
              <span>Filter</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8}>
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                setFilters((f) => ({ ...f, favoritesOnly: !f.favoritesOnly }));
              }}
            >
              <span className="w-4 grid place-items-center">
                <Star className="h-4 w-4 text-amber-500" />
              </span>
              Favorites
            </DropdownMenuItem>
            <DropdownMenuSeparator />

            {/* Status submenu */}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 grid place-items-center">
                    <span className="h-2 w-2 rounded-full bg-gray-400" />
                  </span>
                  <span>Status</span>
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    selectAllIn('status', STATUS_OPTIONS);
                  }
                  if ((e.metaKey || e.ctrlKey) && (e.key === 'Backspace' || e.key === 'Delete')) {
                    e.preventDefault();
                    clearAllIn('status');
                  }
                  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    clearAllIn('status');
                  }
                  if ((e.altKey || e.key.toLowerCase() === 'i' && (e.metaKey || e.ctrlKey))) {
                    // Alt or Cmd/Ctrl+I to invert
                    e.preventDefault();
                    invertSelectionIn('status', STATUS_OPTIONS);
                  }
                }}
              >
                {STATUS_OPTIONS.map((opt, i) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onSelect={(e) => { e.preventDefault(); toggleOptionWithRange('status', STATUS_OPTIONS, i); }}
                    onKeyDown={(e) => {
                      if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                        const delta = e.key === 'ArrowDown' ? 1 : -1;
                        const nextIndex = Math.max(0, Math.min(STATUS_OPTIONS.length - 1, i + delta));
                        toggleOptionWithRange('status', STATUS_OPTIONS, nextIndex);
                      }
                    }}
                  >
                    <Checkbox
                      checked={filters.statuses.has(opt.value)}
                      onCheckedChange={() => toggleOptionWithRange('status', STATUS_OPTIONS, i)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className={`ml-2 mr-2 h-2 w-2 rounded-full ${opt.dot}`} /> {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            {/* Engagement submenu */}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 grid place-items-center">
                    <Activity className="h-4 w-4 text-gray-400" />
                  </span>
                  <span>Engagement</span>
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    selectAllIn('engagement', ENGAGEMENT_OPTIONS);
                  }
                  if ((e.metaKey || e.ctrlKey) && (e.key === 'Backspace' || e.key === 'Delete')) {
                    e.preventDefault();
                    clearAllIn('engagement');
                  }
                  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    clearAllIn('engagement');
                  }
                  if ((e.altKey || e.key.toLowerCase() === 'i' && (e.metaKey || e.ctrlKey))) {
                    e.preventDefault();
                    invertSelectionIn('engagement', ENGAGEMENT_OPTIONS);
                  }
                }}
              >
                {ENGAGEMENT_OPTIONS.map((opt, i) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onSelect={(e) => { e.preventDefault(); toggleOptionWithRange('engagement', ENGAGEMENT_OPTIONS, i); }}
                    onKeyDown={(e) => {
                      if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                        const delta = e.key === 'ArrowDown' ? 1 : -1;
                        const nextIndex = Math.max(0, Math.min(ENGAGEMENT_OPTIONS.length - 1, i + delta));
                        toggleOptionWithRange('engagement', ENGAGEMENT_OPTIONS, nextIndex);
                      }
                    }}
                  >
                    <Checkbox
                      checked={filters.engagements.has(opt.value)}
                      onCheckedChange={() => toggleOptionWithRange('engagement', ENGAGEMENT_OPTIONS, i)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className={`ml-2 mr-2 h-2 w-2 rounded-full ${opt.dot}`} /> {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            {/* Type submenu */}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 grid place-items-center">
                    <Hexagon className="h-4 w-4 text-gray-400" />
                  </span>
                  <span>Type</span>
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    selectAllIn('type', COMPANY_TYPE_OPTIONS);
                  }
                  if ((e.metaKey || e.ctrlKey) && (e.key === 'Backspace' || e.key === 'Delete')) {
                    e.preventDefault();
                    clearAllIn('type');
                  }
                  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    clearAllIn('type');
                  }
                  if ((e.altKey || e.key.toLowerCase() === 'i' && (e.metaKey || e.ctrlKey))) {
                    e.preventDefault();
                    invertSelectionIn('type', COMPANY_TYPE_OPTIONS);
                  }
                }}
              >
                {COMPANY_TYPE_OPTIONS.map((opt, i) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onSelect={(e) => { e.preventDefault(); toggleOptionWithRange('type', COMPANY_TYPE_OPTIONS, i); }}
                    onKeyDown={(e) => {
                      if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                        const delta = e.key === 'ArrowDown' ? 1 : -1;
                        const nextIndex = Math.max(0, Math.min(COMPANY_TYPE_OPTIONS.length - 1, i + delta));
                        toggleOptionWithRange('type', COMPANY_TYPE_OPTIONS, nextIndex);
                      }
                    }}
                  >
                    <Checkbox
                      checked={filters.types.has(opt.value)}
                      onCheckedChange={() => toggleOptionWithRange('type', COMPANY_TYPE_OPTIONS, i)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className={`ml-2 mr-2 h-2 w-2 rounded-full ${opt.dot}`} /> {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            {/* Industry submenu */}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 grid place-items-center">
                    <Factory className="h-4 w-4 text-gray-400" />
                  </span>
                  <span>Industry</span>
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    selectAllIn('industry', INDUSTRY_OPTIONS);
                  }
                  if ((e.metaKey || e.ctrlKey) && (e.key === 'Backspace' || e.key === 'Delete')) {
                    e.preventDefault();
                    clearAllIn('industry');
                  }
                  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    clearAllIn('industry');
                  }
                  if ((e.altKey || e.key.toLowerCase() === 'i' && (e.metaKey || e.ctrlKey))) {
                    e.preventDefault();
                    invertSelectionIn('industry', INDUSTRY_OPTIONS);
                  }
                }}
              >
                {INDUSTRY_OPTIONS.map((opt, i) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onSelect={(e) => { e.preventDefault(); toggleOptionWithRange('industry', INDUSTRY_OPTIONS, i); }}
                    onKeyDown={(e) => {
                      if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                        const delta = e.key === 'ArrowDown' ? 1 : -1;
                        const nextIndex = Math.max(0, Math.min(INDUSTRY_OPTIONS.length - 1, i + delta));
                        toggleOptionWithRange('industry', INDUSTRY_OPTIONS, nextIndex);
                      }
                    }}
                  >
                    <Checkbox
                      checked={filters.industries.has(opt.value)}
                      onCheckedChange={() => toggleOptionWithRange('industry', INDUSTRY_OPTIONS, i)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className={`ml-2 mr-2 h-2 w-2 rounded-full ${opt.dot}`} /> {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={(e) => { e.preventDefault(); clearAllFilters(); }}>
              Clear all filters
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="relative flex-1 border border-input bg-background rounded-md overflow-hidden">
          {/* Visual key hint when empty */}
          {searchQuery.trim().length === 0 && (
            <div className="absolute inset-y-0 left-0 flex items-center pointer-events-none px-3 text-muted-foreground z-0">
              <span className="mr-2 rounded border bg-muted px-1.5 py-0.5 text-[10px] leading-none">{searchHintKey}</span>
              <span className="text-sm">Search companies...</span>
            </div>
          )}
          {/* Background suggestion text */}
          {showSuggestions &&
            suggestions.length > 0 &&
            suggestions[0].toLowerCase().startsWith(searchQuery.toLowerCase()) && (
              <div className="absolute top-0 left-0 right-0 bottom-0 flex items-center pointer-events-none px-3 py-2 z-0">
                <span className="text-sm truncate">
                  <span className="text-transparent">{searchQuery}</span>
                  <span className="text-gray-400">
                    {suggestions[0].substring(searchQuery.length)}
                  </span>
                </span>
              </div>
            )}
          {/* Input field */}
          <input
            type="text"
            placeholder=""
            className="w-full bg-transparent px-3 py-2 text-sm outline-none relative z-10"
            value={searchQuery}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onFocus={() => setShowSuggestions(searchQuery.trim().length > 0)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
            ref={searchInputRef}
          />
        </div>
      </div>

      {/* Active filter chips */}
      {(filters.favoritesOnly || filters.statuses.size || filters.engagements.size || filters.types.size || filters.industries.size) ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {filters.favoritesOnly && (
            <Badge variant="secondary" className="gap-1">
              <Star className="h-3 w-3 text-amber-500" /> Favorites
              <button className="ml-1" onClick={() => setFilters((f) => ({ ...f, favoritesOnly: false }))}>×</button>
            </Badge>
          )}
          {Array.from(filters.statuses).map(v => (
            <Badge key={`s-${v}`} variant="secondary" className="gap-1">
              <span className={`h-2 w-2 rounded-full ${getStatusMeta(v)?.dot}`} /> {getStatusMeta(v)?.label ?? v}
              <button className="ml-1" onClick={() => setFilters((f) => { const next = new Set(f.statuses); next.delete(v); return { ...f, statuses: next }; })}>×</button>
            </Badge>
          ))}
          {Array.from(filters.engagements).map(v => (
            <Badge key={`e-${v}`} variant="secondary" className="gap-1">
              <span className={`h-2 w-2 rounded-full ${getEngagementMeta(v)?.dot}`} /> {getEngagementMeta(v)?.label ?? v}
              <button className="ml-1" onClick={() => setFilters((f) => { const next = new Set(f.engagements); next.delete(v); return { ...f, engagements: next }; })}>×</button>
            </Badge>
          ))}
          {Array.from(filters.types).map(v => (
            <Badge key={`t-${v}`} variant="secondary" className="gap-1">
              <span className={`h-2 w-2 rounded-full ${getTypeMeta(v)?.dot}`} /> {getTypeMeta(v)?.label ?? v}
              <button className="ml-1" onClick={() => setFilters((f) => { const next = new Set(f.types); next.delete(v); return { ...f, types: next }; })}>×</button>
            </Badge>
          ))}
          {Array.from(filters.industries).map(v => (
            <Badge key={`i-${v}`} variant="secondary" className="gap-1">
              <span className={`h-2 w-2 rounded-full ${getIndustryMeta(v)?.dot}`} /> {getIndustryMeta(v)?.label ?? v}
              <button className="ml-1" onClick={() => setFilters((f) => { const next = new Set(f.industries); next.delete(v); return { ...f, industries: next }; })}>×</button>
            </Badge>
          ))}
          <Button variant="ghost" size="sm" onClick={clearAllFilters}>Clear all</Button>
        </div>
      ) : null}

      {/* Kanban Board */}
      <KanbanProvider
        columns={columns}
        data={filteredCompanies}
        selectedItems={new Set(Array.from(selectedCompanies).map(id => id.toString()))}
        selectAllColumns={selectAllColumns}
        totalByColumn={totalByColumn}
        onDragEnd={handleDragEnd}
        onDragOver={() => {
          // Prevent the default drag over behavior that mutates data
          // We handle all state changes in our handleDragEnd
        }}
        // Don't provide onDataChange to prevent internal mutations
      >
        {(column) => {
          const columnCompanies = companies.filter(company => company.column === column.id);
          const isWholeColumnSelected = selectAllColumns?.has(column.id) ?? false;
          const allSelected = columnCompanies.length > 0 &&
            columnCompanies.every(company => selectedCompanies.has(parseInt(company.id)));
          const someSelected = columnCompanies.some(company => selectedCompanies.has(parseInt(company.id)));
          const headerChecked: boolean | 'indeterminate' = isWholeColumnSelected ? true : (allSelected
            ? true
            : (someSelected ? 'indeterminate' : false));

          return (
            <KanbanBoard id={column.id} key={column.id}>
              <KanbanHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 pl-3">
                    <Checkbox
                      checked={headerChecked}
                      onCheckedChange={(checked) => onSelectAll(column.id, checked === true)}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span>{column.name}</span>
                    <Badge variant="secondary">{totalByColumn?.[column.id] ?? columnCompanies.length}</Badge>
                  </div>
                </div>
              </KanbanHeader>

              <KanbanCards
                id={column.id}
                page={pageByColumn?.[column.id] ?? 1}
                pageSize={pageSize ?? 25}
                total={totalByColumn?.[column.id]}
                onPageChange={onPageChange}
              >
                {(item) => {
                  const company = item as CompanyKanbanItem;
                  // Pending visual state removed as per UX change
                  const labels = {
                    favorited: Boolean(company.favorited),
                    status: company.status ?? null,
                    engagement: company.engagement ?? null,
                    company_type: company.company_type ?? null,
                    industry: company.industry ?? null,
                  };

                  return (
                    <KanbanCard
                      column={column.id}
                      id={company.id.toString()}
                      key={company.id}
                      name={company.company_name}
                    >
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={selectedCompanies.has(parseInt(company.id))}
                          disabled={hasPendingOperations}
                          onCheckedChange={(checked) => onCompanySelect(company.id, checked === true)}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="m-0 font-medium text-sm truncate">{company.company_name}</p>
                        </div>
                        {/* Favorite star on top row */}
                        <span
                          className={`text-lg cursor-pointer ${labels.favorited ? 'text-orange-500' : 'text-gray-300 hover:text-orange-400'}`}
                          onClick={(e) => { e.stopPropagation(); onToggleFavorite(company.id); }}
                        >
                          {labels.favorited ? '★' : '☆'}
                        </span>
                      </div>

                      {/* Content row with icons and favorite */}
                      <div className="mt-2 flex items-center justify-between">
                        <TooltipProvider>
                          <div className="flex items-center gap-2">
                            {/* Status dot dropdown */}
                            <DropdownMenu>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      aria-label="Change status"
                                      className="h-6 w-6 grid place-items-center rounded hover:bg-accent"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <span className={`h-2.5 w-2.5 rounded-full ${getStatusMeta(labels.status)?.dot || 'bg-gray-400'}`} />
                                    </button>
                                  </DropdownMenuTrigger>
                                </TooltipTrigger>
                                <TooltipContent>{getStatusMeta(labels.status)?.label || 'Status'}</TooltipContent>
                              </Tooltip>
                              <DropdownMenuContent align="end" sideOffset={4} onClick={(e) => e.stopPropagation()}>
                                <DropdownMenuItem onSelect={() => onSetLabels(company.id, { status: null })}>
                                  <span className="mr-2 h-2 w-2 rounded-full bg-gray-300" />
                                  Clear
                                </DropdownMenuItem>
                                {STATUS_OPTIONS.map(opt => (
                                  <DropdownMenuItem key={opt.value} onSelect={() => onSetLabels(company.id, { status: opt.value })}>
                                    <span className={`mr-2 h-2 w-2 rounded-full ${opt.dot}`} />
                                    {opt.label}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>

                            {/* Engagement icon dropdown */}
                            <DropdownMenu>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      aria-label="Change engagement"
                                      className="h-6 w-6 grid place-items-center rounded hover:bg-accent"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Activity className={`h-4 w-4 ${getEngagementMeta(labels.engagement)?.icon || 'text-gray-400'}`} />
                                    </button>
                                  </DropdownMenuTrigger>
                                </TooltipTrigger>
                                <TooltipContent>{getEngagementMeta(labels.engagement)?.label || 'Engagement'}</TooltipContent>
                              </Tooltip>
                              <DropdownMenuContent align="end" sideOffset={4} onClick={(e) => e.stopPropagation()}>
                                <DropdownMenuItem onSelect={() => onSetLabels(company.id, { engagement: null })}>
                                  <span className="mr-2 h-2 w-2 rounded-full bg-gray-300" />
                                  Clear
                                </DropdownMenuItem>
                                {ENGAGEMENT_OPTIONS.map(opt => (
                                  <DropdownMenuItem key={opt.value} onSelect={() => onSetLabels(company.id, { engagement: opt.value })}>
                                    <span className={`mr-2 h-2 w-2 rounded-full ${opt.dot}`} />
                                    {opt.label}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>

                            {/* Company type icon dropdown */}
                            <DropdownMenu>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      aria-label="Change type"
                                      className="h-6 w-6 grid place-items-center rounded hover:bg-accent"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Hexagon className={`h-4 w-4 ${getTypeMeta(labels.company_type)?.icon || 'text-gray-400'}`} />
                                    </button>
                                  </DropdownMenuTrigger>
                                </TooltipTrigger>
                                <TooltipContent>{getTypeMeta(labels.company_type)?.label || 'Type'}</TooltipContent>
                              </Tooltip>
                              <DropdownMenuContent align="end" sideOffset={4} onClick={(e) => e.stopPropagation()}>
                                <DropdownMenuItem onSelect={() => onSetLabels(company.id, { company_type: null })}>
                                  <span className="mr-2 h-2 w-2 rounded-full bg-gray-300" />
                                  Clear
                                </DropdownMenuItem>
                                {COMPANY_TYPE_OPTIONS.map(opt => (
                                  <DropdownMenuItem key={opt.value} onSelect={() => onSetLabels(company.id, { company_type: opt.value })}>
                                    <span className={`mr-2 h-2 w-2 rounded-full ${opt.dot}`} />
                                    {opt.label}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>

                            {/* Industry icon dropdown */}
                            <DropdownMenu>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      aria-label="Change industry"
                                      className="h-6 w-6 grid place-items-center rounded hover:bg-accent"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Factory className={`h-4 w-4 ${getIndustryMeta(labels.industry)?.icon || 'text-gray-400'}`} />
                                    </button>
                                  </DropdownMenuTrigger>
                                </TooltipTrigger>
                                <TooltipContent>{getIndustryMeta(labels.industry)?.label || 'Industry'}</TooltipContent>
                              </Tooltip>
                              <DropdownMenuContent align="end" sideOffset={4} onClick={(e) => e.stopPropagation()}>
                                <DropdownMenuItem onSelect={() => onSetLabels(company.id, { industry: null })}>
                                  <span className="mr-2 h-2 w-2 rounded-full bg-gray-300" />
                                  Clear
                                </DropdownMenuItem>
                                {INDUSTRY_OPTIONS.map(opt => (
                                  <DropdownMenuItem key={opt.value} onSelect={() => onSetLabels(company.id, { industry: opt.value })}>
                                    <span className={`mr-2 h-2 w-2 rounded-full ${opt.dot}`} />
                                    {opt.label}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TooltipProvider>
                      </div>

                    </KanbanCard>
                  );
                }}
              </KanbanCards>
            </KanbanBoard>
          );
        }}
      </KanbanProvider>
    </div>
  );
};

export default KanbanBoardComponent;
