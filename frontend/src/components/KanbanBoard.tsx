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
import { getCollectionsById, ICompany } from "../utils/jam-api";

interface KanbanBoardProps {
  selectedCollectionId: string;
}

interface CompanyKanbanItem extends ICompany {
  column: string;
}

const KanbanBoardComponent = ({ selectedCollectionId }: KanbanBoardProps) => {
  const [companies, setCompanies] = useState<CompanyKanbanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCompanies, setSelectedCompanies] = useState<Set<number>>(new Set());
  const [offset, setOffset] = useState(0);
  const [pageSize] = useState(25);

  // Define our collections as columns
  const columns = [
    { id: "my-list", name: "My List", color: "#6B7280" },
    { id: "liked-companies", name: "Liked Companies", color: "#F59E0B" },
    { id: "companies-to-ignore", name: "Companies to Ignore", color: "#EF4444" },
  ];

  // Load companies for the selected collection
  useEffect(() => {
    const loadCompanies = async () => {
      setLoading(true);
      try {
        const response = await getCollectionsById(selectedCollectionId, offset, pageSize);
        const kanbanItems: CompanyKanbanItem[] = response.companies.map(company => ({
          ...company,
          column: selectedCollectionId, // All companies start in the selected collection
        }));
        setCompanies(kanbanItems);
      } catch (error) {
        console.error("Error loading companies:", error);
      } finally {
        setLoading(false);
      }
    };

    if (selectedCollectionId) {
      loadCompanies();
    }
  }, [selectedCollectionId, offset, pageSize]);

  // Handle data changes from drag & drop
  const handleDataChange = (newData: CompanyKanbanItem[]) => {
    setCompanies(newData);
    // Here you would typically make an API call to update the backend
    console.log("Companies moved:", newData);
  };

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

  // Handle select all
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
    // Here you would make API calls to update the backend
    console.log(`Moved ${selectedCompanies.size} companies to ${targetColumnId}`);
  };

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
        onDataChange={handleDataChange}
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
