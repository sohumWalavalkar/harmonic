import { useEffect, useState, useCallback } from "react";
import KanbanBoardComponent from "./components/KanbanBoard";
import { ThemeProvider } from "./components/ThemeProvider";
import { ThemeToggle } from "./components/ThemeToggle";
import { getCollectionsMetadata, getCollectionsById, moveCompaniesToCollection, ICompany, ICollection } from "./utils/jam-api";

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
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>();
  const [selectedCompanies, setSelectedCompanies] = useState<Set<number>>(new Set());
  const [pendingOperations, setPendingOperations] = useState<Map<string, boolean>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Load all data on mount
  useEffect(() => {
    const loadAllData = async () => {
      setLoading(true);
      try {
        // Get all collections
        const collectionsResponse = await getCollectionsMetadata();
        setCollections(collectionsResponse);

        // Set default selected collection
        if (collectionsResponse.length > 0) {
          setSelectedCollectionId(collectionsResponse[0].id);
        }

        // Load companies from all collections
        const allCompanies: CompanyKanbanItem[] = [];

        for (const collection of collectionsResponse) {
          try {
            const response = await getCollectionsById(collection.id, 0, 100);

            const kanbanItems: CompanyKanbanItem[] = response.companies.map(company => ({
              ...company,
              id: company.id.toString(),
              column: collection.id,
              name: company.company_name,
            }));

            allCompanies.push(...kanbanItems);
          } catch (error) {
            console.error(`Error loading companies for collection ${collection.collection_name}:`, error);
          }
        }

        setCompanies(allCompanies);
      } catch (error) {
        console.error("Error loading data:", error);
        setError("Failed to load data");
      } finally {
        setLoading(false);
      }
    };

    loadAllData();
  }, []);

  // Update URL when selected collection changes
  useEffect(() => {
    if (selectedCollectionId) {
      window.history.pushState({}, "", `?collection=${selectedCollectionId}`);
    }
  }, [selectedCollectionId]);

  // Handler for moving companies between collections
  const handleMoveCompany = useCallback(async (companyId: string, newCollectionId: string) => {
    const operationId = `move-${companyId}-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));
    setError(null);

    // Store original state for rollback
    const originalData = [...companies];

    // Optimistic UI update
    setCompanies(prev => {
      const updated = prev.map(company =>
        company.id === companyId
          ? { ...company, column: newCollectionId }
          : company
      );
      return updated;
    });

    try {
      // Call backend API
      await moveCompaniesToCollection([parseInt(companyId)], newCollectionId);

      // Success - remove pending operation
      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    } catch (error) {
      console.error(`Failed to move company:`, error);
      // Rollback on error
      setCompanies(originalData);
      setError(`Failed to move company. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    }
  }, [companies]);

  // Handler for moving multiple selected companies
  const handleMoveSelectedCompanies = useCallback(async (targetCollectionId: string) => {
    if (selectedCompanies.size === 0) return;

    const operationId = `bulk-move-${Date.now()}`;
    setPendingOperations(prev => new Map(prev).set(operationId, true));
    setError(null);

    // Store original state for rollback
    const originalData = [...companies];
    const originalSelection = new Set(selectedCompanies);

    // Optimistic UI update
    setCompanies(prev =>
      prev.map(company =>
        selectedCompanies.has(parseInt(company.id))
          ? { ...company, column: targetCollectionId }
          : company
      )
    );
    setSelectedCompanies(new Set());

    try {
      // Call backend API
      await moveCompaniesToCollection(Array.from(selectedCompanies), targetCollectionId);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    } catch (error) {
      // Rollback on error
      setCompanies(originalData);
      setSelectedCompanies(originalSelection);
      setError(`Failed to move ${selectedCompanies.size} companies. Please try again.`);

      setPendingOperations(prev => {
        const newMap = new Map(prev);
        newMap.delete(operationId);
        return newMap;
      });
    }
  }, [companies, selectedCompanies]);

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
      <div className="mx-8">
        <div className="font-bold text-xl border-b p-2 mb-4 text-left flex justify-between items-center">
          <span>Harmonic Jam</span>
          <ThemeToggle />
        </div>
      <div className="flex">
        <div className="w-1/5">
          <p className=" font-bold border-b mb-2 pb-2 text-left">
            Collections
          </p>
          <div className="flex flex-col gap-2 text-left">
            {collections?.map((collection) => {
              return (
                <div
                  key={collection.id}
                  className={`py-1 pl-4 hover:cursor-pointer hover:bg-orange-100 ${
                    selectedCollectionId === collection.id &&
                    "bg-orange-500 font-bold text-white"
                  }`}
                  onClick={() => {
                    setSelectedCollectionId(collection.id);
                  }}
                >
                  {collection.collection_name}
                </div>
              );
            })}
          </div>
        </div>
        <div className="w-4/5 ml-4">
          <KanbanBoardComponent
            collections={collections}
            companies={companies}
            selectedCompanies={selectedCompanies}
            pendingOperations={pendingOperations}
            error={error}
            loading={loading}
            onMoveCompany={handleMoveCompany}
            onMoveSelectedCompanies={handleMoveSelectedCompanies}
            onCompanySelect={handleCompanySelect}
            onSelectAll={handleSelectAll}
            onClearError={handleClearError}
          />
        </div>
      </div>
      </div>
    </ThemeProvider>
  );
}

export default App;
