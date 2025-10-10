import { useState, useEffect, useCallback } from "react";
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
import { getCollectionsById, getCollectionsMetadata, ICompany, ICollection } from "../utils/jam-api";

interface CompanyKanbanItem extends Omit<ICompany, 'id'> {
  id: string; // Convert to string for kanban compatibility
  column: string;
  name: string; // Add name property for kanban compatibility
  [key: string]: unknown; // Add index signature for kanban compatibility
}

const KanbanBoardComponent = () => {
  const [companies, setCompanies] = useState<CompanyKanbanItem[]>([]);
  const [collections, setCollections] = useState<ICollection[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCompanies, setSelectedCompanies] = useState<Set<number>>(new Set());
  const [pendingOperations, setPendingOperations] = useState<Map<string, boolean>>(new Map());
  const [error, setError] = useState<string | null>(null);

  // Load all collections and their companies
  useEffect(() => {
    const loadAllData = async () => {
      setLoading(true);
      try {
        // Get all collections
        const collectionsResponse = await getCollectionsMetadata();
        setCollections(collectionsResponse);

        // Load companies from all collections
        const allCompanies: CompanyKanbanItem[] = [];

        for (const collection of collectionsResponse) {
          try {
            const response = await getCollectionsById(collection.id, 0, 100); // Load first 100 companies from each collection
            const kanbanItems: CompanyKanbanItem[] = response.companies.map(company => ({
              ...company,
              id: company.id.toString(), // Convert to string for kanban compatibility
              column: collection.id, // Map collection ID to column
              name: company.company_name, // Add name property for kanban compatibility
            }));
            allCompanies.push(...kanbanItems);
          } catch (error) {
            console.error(`Error loading companies for collection ${collection.collection_name}:`, error);
          }
        }

        setCompanies(allCompanies);
      } catch (error) {
        console.error("Error loading data:", error);
      } finally {
        setLoading(false);
      }
    };

    loadAllData();
  }, []);

  // Create columns from collections
  const columns = collections.map(collection => ({
    id: collection.id,
    name: collection.collection_name,
    color: getColumnColor(collection.collection_name),
  }));

  // Handle individual company selection
  const handleCompanySelect = (companyId: string, checked: boolean) => {
    const newSelected = new Set(selectedCompanies);
    if (checked) {
      newSelected.add(parseInt(companyId));
    } else {
      newSelected.delete(parseInt(companyId));
    }
    setSelectedCompanies(newSelected);
  };

  // Handle select all for a column
  const handleSelectAll = (columnId: string, checked: boolean) => {
    const columnCompanies = companies.filter(company => company.column === columnId);
    const newSelected = new Set(selectedCompanies);

    columnCompanies.forEach(company => {
      const numericId = parseInt(company.id);
      if (checked) {
        newSelected.add(numericId);
      } else {
        newSelected.delete(numericId);
      }
    });

    setSelectedCompanies(newSelected);
  };

  // Optimistic UI update for drag and drop
  const handleOptimisticMove = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      return;
    }

    const activeItem = companies.find((item) => item.id.toString() === active.id);
    const overItem = companies.find((item) => item.id.toString() === over.id);

    if (!activeItem) return;

    // Determine target column
    const targetColumn = overItem?.column ||
      collections.find(col => col.id === over.id)?.id ||
      activeItem.column;

    if (activeItem.column === targetColumn) {
      // Same column - just reorder
      const newData = [...companies];
      const oldIndex = newData.findIndex((item) => item.id.toString() === active.id);
      const newIndex = newData.findIndex((item) => item.id.toString() === over.id);

      if (oldIndex !== -1 && newIndex !== -1) {
        [newData[oldIndex], newData[newIndex]] = [newData[newIndex], newData[oldIndex]];
        setCompanies(newData);
      }
      return;
    }

    // Different column - optimistic update
    const operationId = `move-${active.id}-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));
    setError(null);

    // Store original state for rollback
    const originalData = [...companies];

    // Optimistically update UI immediately
    const optimisticData = companies.map(company => {
      if (company.id.toString() === active.id) {
        return { ...company, column: targetColumn };
      }
      return company;
    });
    setCompanies(optimisticData);

    try {
      // TODO: Replace with actual API call when backend supports it
      // await moveCompanyToCollection(activeItem.id, targetColumn);

      // Simulate API call delay
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Success - remove pending operation
      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });

    } catch (error) {
      // Rollback on error
      setCompanies(originalData);
      setError(`Failed to move ${activeItem.company_name}. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    }
  }, [companies, collections]);

  // Handle moving selected companies to another collection
  const handleMoveSelected = async (targetColumnId: string) => {
    if (selectedCompanies.size === 0) return;

    const operationId = `bulk-move-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));
    setError(null);

    // Store original state for rollback
    const originalData = [...companies];

    // Optimistically update UI immediately
    const optimisticData = companies.map(company => {
      if (selectedCompanies.has(parseInt(company.id))) {
        return { ...company, column: targetColumnId };
      }
      return company;
    });
    setCompanies(optimisticData);
    setSelectedCompanies(new Set());

    try {
      // TODO: Replace with actual API call when backend supports bulk operations
      // await moveCompaniesToCollection(Array.from(selectedCompanies), targetColumnId);

      // Simulate API call delay
      await new Promise(resolve => setTimeout(resolve, 1500));

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });

    } catch (error) {
      // Rollback on error
      setCompanies(originalData);
      setSelectedCompanies(new Set(Array.from(selectedCompanies))); // Restore selection
      setError(`Failed to move ${selectedCompanies.size} companies. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    }
  };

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
                  onClick={() => setError(null)}
                  className="text-red-700 border-red-300 hover:bg-red-50"
                >
                  Dismiss
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Selection Controls */}
      <div className="mb-4 flex gap-2">
        <Button
          onClick={() => handleMoveSelected("liked-companies")}
          disabled={selectedCompanies.size === 0 || hasPendingOperations}
          variant="outline"
        >
          {hasPendingOperations ? "Processing..." : `Move Selected to Liked (${selectedCompanies.size})`}
        </Button>
        <Button
          onClick={() => handleMoveSelected("companies-to-ignore")}
          disabled={selectedCompanies.size === 0 || hasPendingOperations}
          variant="outline"
        >
          {hasPendingOperations ? "Processing..." : `Move Selected to Ignore (${selectedCompanies.size})`}
        </Button>
      </div>

      {/* Kanban Board */}
      <KanbanProvider
        columns={columns}
        data={companies}
        onDragEnd={handleOptimisticMove}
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
                      onCheckedChange={(checked) => handleSelectAll(column.id, checked as boolean)}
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
                          onCheckedChange={(checked) => handleCompanySelect(company.id, checked as boolean)}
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
