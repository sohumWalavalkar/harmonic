import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type SimplePaginationProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  className?: string;
};

export function SimplePagination({ page, totalPages, onPageChange, className }: SimplePaginationProps) {
  const canPrev = page > 1;
  const canNext = page < Math.max(1, totalPages);

  return (
    <div className={cn("flex items-center justify-between px-2 py-2", className)}>
      <Button
        variant="outline"
        size="sm"
        disabled={!canPrev}
        onClick={() => canPrev && onPageChange(page - 1)}
      >
        Previous
      </Button>
      <div className="text-xs text-muted-foreground">
        Page <span className="font-medium text-foreground">{page}</span> of {Math.max(1, totalPages)}
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={!canNext}
        onClick={() => canNext && onPageChange(page + 1)}
      >
        Next
      </Button>
    </div>
  );
}


