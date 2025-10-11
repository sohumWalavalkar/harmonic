import { useCallback, useState, useMemo } from "react";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ICollection } from "../utils/jam-api";
// Label option sets
const STATUS_OPTIONS = [
  { value: "contacted", label: "Contacted", color: "bg-blue-100 text-blue-800", dot: "bg-blue-500" },
  { value: "responded", label: "Responded", color: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500" },
  { value: "meeting-scheduled", label: "Meeting Scheduled", color: "bg-violet-100 text-violet-800", dot: "bg-violet-500" },
  { value: "in-progress", label: "In Progress", color: "bg-amber-100 text-amber-800", dot: "bg-amber-500" },
  { value: "on-hold", label: "On Hold", color: "bg-orange-100 text-orange-800", dot: "bg-orange-500" },
  { value: "closed", label: "Closed", color: "bg-gray-100 text-gray-800", dot: "bg-gray-400" },
] as const;
type StatusValue = typeof STATUS_OPTIONS[number]["value"];
const getStatusMeta = (status: string | null | undefined) => STATUS_OPTIONS.find(o => o.value === status);
const ENGAGEMENT_OPTIONS = ["hot-lead", "warm-lead", "cold-lead", "follow-up"] as const;
const COMPANY_TYPE_OPTIONS = ["startup", "enterprise", "sme", "nonprofit"] as const;
const INDUSTRY_OPTIONS = ["tech", "finance", "healthcare", "retail", "manufacturing"] as const;

// Extended company interface for kanban compatibility
interface CompanyKanbanItem {
  id: string;
  column: string;
  name: string;
  company_name: string;
  liked: boolean;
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
}: KanbanBoardComponentProps) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);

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
    if (!searchQuery.trim()) return companies;
    return companies.filter(company =>
      fuzzySearch(searchQuery, company.company_name)
    );
  }, [companies, searchQuery]);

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
          setSearchQuery(suggestions[0]);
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
    setSearchQuery(value);
    setShowSuggestions(value.trim().length > 0);
  }, []);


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

      {/* Search Bar with Inline Autocomplete */}
      <div className="mb-4 relative">
        <div className="relative border border-input bg-background rounded-md overflow-hidden">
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
            placeholder="Search companies..."
            className="w-full bg-transparent px-3 py-2 text-sm outline-none relative z-10"
            value={searchQuery}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onFocus={() => setShowSuggestions(searchQuery.trim().length > 0)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
          />
        </div>
      </div>

      {/* Kanban Board */}
      <KanbanProvider
        columns={columns}
        data={filteredCompanies}
        selectedItems={new Set(Array.from(selectedCompanies).map(id => id.toString()))}
        onDragEnd={handleDragEnd}
        onDragOver={() => {
          // Prevent the default drag over behavior that mutates data
          // We handle all state changes in our handleDragEnd
        }}
        // Don't provide onDataChange to prevent internal mutations
      >
        {(column) => {
          const columnCompanies = companies.filter(company => company.column === column.id);
          const allSelected = columnCompanies.length > 0 &&
            columnCompanies.every(company => selectedCompanies.has(parseInt(company.id)));
          const someSelected = columnCompanies.some(company => selectedCompanies.has(parseInt(company.id)));
          const headerChecked: boolean | 'indeterminate' = allSelected
            ? true
            : (someSelected ? 'indeterminate' : false);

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
                    <Badge variant="secondary">{columnCompanies.length}</Badge>
                  </div>
                </div>
              </KanbanHeader>

              <KanbanCards id={column.id}>
                {(item) => {
                  const company = item as CompanyKanbanItem;
                  const isPending = Array.from(pendingOperations.keys()).some(opId =>
                    opId.includes(company.id.toString())
                  );
                  const labels = {
                    favorited: Boolean((company as any).favorited),
                    status: (company as any).status as string | null,
                    engagement: (company as any).engagement as string | null,
                    company_type: (company as any).company_type as string | null,
                    industry: (company as any).industry as string | null,
                  };

                  return (
                    <KanbanCard
                      column={column.id}
                      id={company.id.toString()}
                      key={company.id}
                      name={company.company_name}
                      className={isPending ? "opacity-60 animate-pulse" : ""}
                    >
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={selectedCompanies.has(parseInt(company.id))}
                          disabled={hasPendingOperations}
                          onCheckedChange={(checked) => onCompanySelect(company.id, checked === true)}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                        />
                        <div className="flex-1">
                          <p className="m-0 font-medium text-sm">{company.company_name}</p>
                          {isPending && (
                            <p className="m-0 text-xs text-blue-600">Moving...</p>
                          )}
                        </div>
                        {/* Favorited */}
                        <span
                          className={`text-lg cursor-pointer ${labels.favorited ? 'text-orange-500' : 'text-gray-300 hover:text-orange-400'}`}
                          onClick={(e) => { e.stopPropagation(); onToggleFavorite(company.id); }}
                        >
                          {labels.favorited ? '★' : '☆'}
                        </span>
                      </div>
                       {/* Label badges */}
                       <div className="mt-2 flex flex-wrap gap-1">
                         {labels.status && (
                           <Badge className={`text-xxs px-2 py-0.5 ${getStatusMeta(labels.status)?.color || 'bg-gray-100 text-gray-800'}`}>
                             {getStatusMeta(labels.status)?.label || labels.status}
                           </Badge>
                         )}
                        {labels.engagement && (
                          <Badge className="text-xxs px-2 py-0.5 bg-purple-100 text-purple-800">{labels.engagement}</Badge>
                        )}
                        {labels.company_type && (
                          <Badge className="text-xxs px-2 py-0.5 bg-green-100 text-green-800">{labels.company_type}</Badge>
                        )}
                        {labels.industry && (
                          <Badge className="text-xxs px-2 py-0.5 bg-rose-100 text-rose-800">{labels.industry}</Badge>
                        )}
                      </div>
                       {/* Inline label editor */}
                       <div className="mt-2 flex flex-wrap items-center gap-2">
                         {/* Status dropdown (shadcn) */}
                         <DropdownMenu>
                           <DropdownMenuTrigger asChild>
                             <button
                               className="h-7 rounded-md border px-2 text-xs inline-flex items-center gap-2 hover:bg-accent transition-colors"
                               onClick={(e) => e.stopPropagation()}
                             >
                               <span className={`h-2 w-2 rounded-full ${getStatusMeta(labels.status)?.dot || 'bg-gray-400'}`} />
                               {getStatusMeta(labels.status)?.label || 'Status'}
                             </button>
                           </DropdownMenuTrigger>
                           <DropdownMenuContent align="start" sideOffset={4} onClick={(e) => e.stopPropagation()}>
                             <DropdownMenuItem onSelect={() => onSetLabels(company.id, { status: null })}>
                               <span className="mr-2 h-2 w-2 rounded-full bg-gray-300" />
                               Clear
                             </DropdownMenuItem>
                             {STATUS_OPTIONS.map(opt => (
                               <DropdownMenuItem key={opt.value} onSelect={() => onSetLabels(company.id, { status: opt.value as StatusValue })}>
                                 <span className={`mr-2 h-2 w-2 rounded-full ${opt.dot}`} />
                                 {opt.label}
                               </DropdownMenuItem>
                             ))}
                           </DropdownMenuContent>
                         </DropdownMenu>
                        <select
                          className="border rounded-md px-2 py-1 text-xs"
                          value={labels.engagement ?? ""}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onSetLabels(company.id, { engagement: (e.target.value || null) })}
                        >
                          <option value="">engagement</option>
                          {ENGAGEMENT_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                        <select
                          className="border rounded-md px-2 py-1 text-xs"
                          value={labels.company_type ?? ""}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onSetLabels(company.id, { company_type: (e.target.value || null) })}
                        >
                          <option value="">type</option>
                          {COMPANY_TYPE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                        <select
                          className="border rounded-md px-2 py-1 text-xs"
                          value={labels.industry ?? ""}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onSetLabels(company.id, { industry: (e.target.value || null) })}
                        >
                          <option value="">industry</option>
                          {INDUSTRY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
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
