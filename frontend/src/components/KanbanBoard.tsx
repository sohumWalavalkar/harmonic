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
import { Input } from "@/components/ui/input";
import { ICollection } from "../utils/jam-api";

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
}: KanbanBoardComponentProps) => {
  const [searchQuery, setSearchQuery] = useState("");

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

    // Different column - call back to App to handle the move
    await onMoveCompany(activeItem.id, targetColumn);
  }, [companies, collections, onMoveCompany]);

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

      {/* Search Bar */}
      <div className="mb-4">
        <Input
          placeholder="Search companies..."
          className="w-full"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {/* Kanban Board */}
      <KanbanProvider
        columns={columns}
        data={filteredCompanies}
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

          return (
            <KanbanBoard id={column.id} key={column.id}>
              <KanbanHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: column.color }}
                    />
                    <span>{column.name}</span>
                    <Badge variant="secondary">{columnCompanies.length}</Badge>
                  </div>

                  {/* Select All Checkbox */}
                  <div className="flex items-center gap-2">
                    <Checkbox
                      checked={allSelected}
                      ref={(el) => {
                        if (el && el instanceof HTMLInputElement) {
                          el.indeterminate = someSelected && !allSelected;
                        }
                      }}
                      onCheckedChange={(checked) => onSelectAll(column.id, checked as boolean)}
                    />
                    <span className="text-xs text-muted-foreground">Select All</span>
                  </div>
                </div>
              </KanbanHeader>

              <KanbanCards id={column.id}>
                {(item) => {
                  const company = item as CompanyKanbanItem;
                  const isPending = Array.from(pendingOperations.keys()).some(opId =>
                    opId.includes(company.id.toString())
                  );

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
                          onCheckedChange={(checked) => onCompanySelect(company.id, checked as boolean)}
                        />
                        <div className="flex-1">
                          <p className="m-0 font-medium text-sm">{company.company_name}</p>
                          <p className="m-0 text-xs text-muted-foreground">ID: {company.id}</p>
                          {isPending && (
                            <p className="m-0 text-xs text-blue-600">Moving...</p>
                          )}
                        </div>
                        {company.liked && (
                          <Badge variant="default" className="text-xs">
                            Liked
                          </Badge>
                        )}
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
