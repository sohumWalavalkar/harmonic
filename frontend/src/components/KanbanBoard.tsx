import { useState, useEffect } from "react";
import {
  KanbanBoard,
  KanbanCard,
  KanbanCards,
  KanbanHeader,
  KanbanProvider,
} from "@/components/ui/shadcn-io/kanban";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getCollectionsById, getCollectionsMetadata, ICompany, ICollection } from "../utils/jam-api";

interface CompanyKanbanItem extends ICompany {
  column: string;
}

const KanbanBoardComponent = () => {
  const [companies, setCompanies] = useState<CompanyKanbanItem[]>([]);
  const [collections, setCollections] = useState<ICollection[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCompanies, setSelectedCompanies] = useState<Set<number>>(new Set());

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
              column: collection.id, // Map collection ID to column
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
  const handleCompanySelect = (companyId: number, checked: boolean) => {
    const newSelected = new Set(selectedCompanies);
    if (checked) {
      newSelected.add(companyId);
    } else {
      newSelected.delete(companyId);
    }
    setSelectedCompanies(newSelected);
  };

  // Handle select all for a column
  const handleSelectAll = (columnId: string, checked: boolean) => {
    const columnCompanies = companies.filter(company => company.column === columnId);
    const newSelected = new Set(selectedCompanies);

    columnCompanies.forEach(company => {
      if (checked) {
        newSelected.add(company.id);
      } else {
        newSelected.delete(company.id);
      }
    });

    setSelectedCompanies(newSelected);
  };

  // Handle moving selected companies to another collection
  const handleMoveSelected = (targetColumnId: string) => {
    const newData = companies.map(company => {
      if (selectedCompanies.has(company.id)) {
        return { ...company, column: targetColumnId };
      }
      return company;
    });

    setCompanies(newData);
    setSelectedCompanies(new Set());
    console.log(`Moved ${selectedCompanies.size} companies to ${targetColumnId}`);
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

  return (
    <div className="w-full">
      {/* Selection Controls */}
      <div className="mb-4 flex gap-2">
        <Button
          onClick={() => handleMoveSelected("liked-companies")}
          disabled={selectedCompanies.size === 0}
          variant="outline"
        >
          Move Selected to Liked ({selectedCompanies.size})
        </Button>
        <Button
          onClick={() => handleMoveSelected("companies-to-ignore")}
          disabled={selectedCompanies.size === 0}
          variant="outline"
        >
          Move Selected to Ignore ({selectedCompanies.size})
        </Button>
      </div>

      {/* Kanban Board */}
      <KanbanProvider
        columns={columns}
        data={companies}
        onDataChange={() => {}} // Disable drag & drop for now
      >
        {(column) => {
          const columnCompanies = companies.filter(company => company.column === column.id);
          const allSelected = columnCompanies.length > 0 &&
            columnCompanies.every(company => selectedCompanies.has(company.id));
          const someSelected = columnCompanies.some(company => selectedCompanies.has(company.id));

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
                        if (el) el.indeterminate = someSelected && !allSelected;
                      }}
                      onCheckedChange={(checked) => handleSelectAll(column.id, checked as boolean)}
                    />
                    <span className="text-xs text-muted-foreground">Select All</span>
                  </div>
                </div>
              </KanbanHeader>

              <KanbanCards id={column.id}>
                {(company: CompanyKanbanItem) => (
                  <KanbanCard
                    column={column.id}
                    id={company.id.toString()}
                    key={company.id}
                    name={company.company_name}
                  >
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={selectedCompanies.has(company.id)}
                        onCheckedChange={(checked) => handleCompanySelect(company.id, checked as boolean)}
                      />
                      <div className="flex-1">
                        <p className="m-0 font-medium text-sm">{company.company_name}</p>
                        <p className="m-0 text-xs text-muted-foreground">ID: {company.id}</p>
                      </div>
                      {company.liked && (
                        <Badge variant="default" className="text-xs">
                          Liked
                        </Badge>
                      )}
                    </div>
                  </KanbanCard>
                )}
              </KanbanCards>
            </KanbanBoard>
          );
        }}
      </KanbanProvider>
    </div>
  );
};

export default KanbanBoardComponent;
