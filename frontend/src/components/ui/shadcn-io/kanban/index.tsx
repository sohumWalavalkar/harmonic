'use client';

import type {
  Announcements,
  DndContextProps,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  CollisionDetection,
} from '@dnd-kit/core';
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  createContext,
  type HTMLAttributes,
  type ReactNode,
  useContext,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import tunnel from 'tunnel-rat';
import { Card } from '@/components/ui/card';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { SimplePagination } from '@/components/ui/pagination';
import { cn } from '@/lib/utils';

const t = tunnel();

export type { DragEndEvent } from '@dnd-kit/core';

type KanbanItemProps = {
  id: string;
  name: string;
  column: string;
} & Record<string, unknown>;

type KanbanColumnProps = {
  id: string;
  name: string;
} & Record<string, unknown>;

type KanbanContextProps<
  T extends KanbanItemProps = KanbanItemProps,
  C extends KanbanColumnProps = KanbanColumnProps,
> = {
  columns: C[];
  data: T[];
  activeCardId: string | null;
  selectedItems?: Set<string>;
  selectAllColumns?: Set<string>;
  totalByColumn?: Record<string, number>;
};

const KanbanContext = createContext<KanbanContextProps>({
  columns: [],
  data: [],
  activeCardId: null,
  selectedItems: new Set(),
});

export type KanbanBoardProps = {
  id: string;
  children: ReactNode;
  className?: string;
};

export const KanbanBoard = ({ id, children, className }: KanbanBoardProps) => {
  const { setNodeRef } = useDroppable({
    id,
  });
  // No outline on hover/drag; context is not needed here anymore

  return (
    <div
      className={cn(
        'flex size-full min-h-40 flex-col overflow-hidden rounded-md bg-transparent text-xs transition-all',
        className
      )}
      ref={setNodeRef}
    >
      {children}
    </div>
  );
};

export type KanbanCardProps<T extends KanbanItemProps = KanbanItemProps> = T & {
  children?: ReactNode;
  className?: string;
};

export const KanbanCard = <T extends KanbanItemProps = KanbanItemProps>({
  id,
  name,
  children,
  className,
}: KanbanCardProps<T>) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transition,
    transform,
    isDragging,
  } = useSortable({
    id,
  });
  const { activeCardId, selectedItems = new Set(), data, selectAllColumns, totalByColumn } = useContext(KanbanContext) as KanbanContextProps;

  const isSelected = selectedItems.has(id);
  const isActiveCard = activeCardId === id;
  const selectedCount = selectedItems.size;
  const isMultiDrag = Boolean(activeCardId) && selectedCount > 1;
  const shouldHideCard = isMultiDrag && isSelected;

  const style = {
    transition,
    transform: CSS.Transform.toString(transform),
    // Hide the entire wrapper (keeps layout space) for selected items during multi-drag
    visibility: shouldHideCard ? ('hidden' as const) : undefined,
  };

  return (
    <>
      <div style={style} {...listeners} {...attributes} ref={setNodeRef}>
        <Card
          className={cn(
            'cursor-grab gap-4 rounded-md p-3 shadow-sm bg-secondary border',
            isDragging && 'pointer-events-none cursor-grabbing opacity-30',
            // Hide all selected cards during a multi-select drag so only the overlay shows
            shouldHideCard && 'opacity-0',
            isSelected && !isDragging && !isMultiDrag && 'ring-2 ring-primary/50',
            className
          )}
        >
          {children ?? <p className="m-0 font-medium text-sm">{name}</p>}
        </Card>
      </div>
      {isActiveCard && (
        <t.In>
          {/* Multi-select drag overlay */}
          {(() => {
            const activeItem = data.find((item) => item.id === id);
            const activeColumnId = activeItem?.column;
            const isWholeColumn = activeColumnId ? selectAllColumns?.has(activeColumnId) : false;
            const columnCount = activeColumnId
              ? (typeof totalByColumn?.[activeColumnId] === 'number'
                  ? totalByColumn![activeColumnId]
                  : data.filter((d) => d.column === activeColumnId).length)
              : selectedCount;
            const displayCount = isWholeColumn ? columnCount : selectedCount;
            return displayCount > 1 ? (
            <Card className="cursor-grabbing gap-3 rounded-md p-3 shadow-lg ring-2 ring-primary bg-secondary border transform -rotate-2">
              <div className="flex items-center gap-2">
                <div className="bg-primary text-primary-foreground rounded-full px-2 py-1 text-xs font-bold">{displayCount}</div>
                <span className="text-sm font-medium">Multiple items</span>
              </div>
            </Card>
            ) : (
            <Card
              className={cn(
                'cursor-grabbing gap-4 rounded-md p-3 shadow-lg ring-2 ring-primary bg-secondary border',
                className
              )}
            >
              {children ?? <p className="m-0 font-medium text-sm">{name}</p>}
            </Card>
            );
          })()}
        </t.In>
      )}
    </>
  );
};

export type KanbanCardsProps<T extends KanbanItemProps = KanbanItemProps> =
  Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'id'> & {
    children: (item: T) => ReactNode;
    id: string;
    // pagination
    page?: number;
    pageSize?: number;
    total?: number;
    onPageChange?: (columnId: string, page: number) => void;
  };

export const KanbanCards = <T extends KanbanItemProps = KanbanItemProps>({
  children,
  className,
  page = 1,
  pageSize = 25,
  total,
  onPageChange,
  ...props
}: KanbanCardsProps<T>) => {
  const { data } = useContext(KanbanContext) as KanbanContextProps<T>;
  const allColumnData = data.filter((item) => item.column === props.id);
  const items = allColumnData.map((item) => item.id);
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  const pageData = allColumnData.slice(start, end);
  const totalItems = typeof total === 'number' ? total : allColumnData.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  const viewportRef = useRef<HTMLDivElement | null>(null);

  return (
    <ScrollArea className="overflow-hidden" viewportRef={viewportRef}>
      <SortableContext items={items}>
        <div
          className={cn('flex flex-grow flex-col gap-2 p-2', className)}
          {...props}
        >
          {pageData.map(children)}
          {totalItems > 0 && (
            <SimplePagination
              page={page}
              totalPages={totalPages}
              onPageChange={(next) => onPageChange?.(props.id, next)}
              className="mt-2"
            />
          )}
        </div>
      </SortableContext>
      <ScrollBar orientation="vertical" />
    </ScrollArea>
  );
};

export type KanbanHeaderProps = HTMLAttributes<HTMLDivElement>;

export const KanbanHeader = ({ className, ...props }: KanbanHeaderProps) => (
  <div className={cn('m-0 p-2 font-semibold text-sm', className)} {...props} />
);

export type KanbanProviderProps<
  T extends KanbanItemProps = KanbanItemProps,
  C extends KanbanColumnProps = KanbanColumnProps,
> = Omit<DndContextProps, 'children'> & {
  children: (column: C) => ReactNode;
  className?: string;
  columns: C[];
  data: T[];
  selectedItems?: Set<string>;
  selectAllColumns?: Set<string>;
  totalByColumn?: Record<string, number>;
  onDataChange?: (data: T[]) => void;
  onDragStart?: (event: DragStartEvent) => void;
  onDragEnd?: (event: DragEndEvent) => void;
  onDragOver?: (event: DragOverEvent) => void;
};

export const KanbanProvider = <
  T extends KanbanItemProps = KanbanItemProps,
  C extends KanbanColumnProps = KanbanColumnProps,
>({
  children,
  onDragStart,
  onDragEnd,
  onDragOver,
  className,
  columns,
  data,
  selectedItems = new Set(),
  selectAllColumns,
  totalByColumn,
  onDataChange,
  ...props
}: KanbanProviderProps<T, C>) => {
  const [activeCardId, setActiveCardId] = useState<string | null>(null);

  // Collision detection that prefers the container under the pointer, including empty containers
  const itemIdSet = new Set(data.map((d) => d.id));
  const containerIdSet = new Set<string>([
    ...columns.map((c) => c.id),
    ...columns.map((c) => `${c.id}__empty`),
  ]);
  const columnAwareCollision: CollisionDetection = (args) => {
    const pointerHits = pointerWithin(args);
    if (pointerHits.length > 0) {
      // Prefer sortable items (for reordering), else containers (including empty)
      const overItem = pointerHits.find((c) => itemIdSet.has(c.id as string));
      if (overItem) return [overItem];
      const overContainer = pointerHits.find((c) => containerIdSet.has(c.id as string));
      if (overContainer) return [overContainer];
      return [pointerHits[0]];
    }
    const center = closestCenter(args);
    if (center.length > 0) {
      const overItem = center.find((c) => itemIdSet.has(c.id as string));
      if (overItem) return [overItem];
      const overContainer = center.find((c) => containerIdSet.has(c.id as string));
      if (overContainer) return [overContainer];
    }
    return center;
  };

  const sensors = useSensors(
    // Require a small pointer movement to begin dragging so clicks on
    // interactive children (e.g., checkboxes) don't start a drag.
    useSensor(MouseSensor, {
      activationConstraint: { distance: 8 },
    }),
    // Add a slight delay on touch to reduce accidental drags when tapping.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 5 },
    }),
    useSensor(KeyboardSensor)
  );

  const handleDragStart = (event: DragStartEvent) => {
    const card = data.find((item) => item.id === event.active.id);
    if (card) {
      setActiveCardId(event.active.id as string);
    }
    try {
      const name = card?.name ?? (card as any)?.company_name;
      // eslint-disable-next-line no-console
      console.info('[Drag] start', {
        id: String(event.active.id),
        name,
        fromColumn: card?.column,
      });
    } catch {}
    onDragStart?.(event);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;

    if (!over) {
      return;
    }

    const activeItem = data.find((item) => item.id === active.id);
    const overItem = data.find((item) => item.id === over.id);

    if (!(activeItem)) {
      return;
    }

    const activeColumn = activeItem.column;
    const overColumn =
      overItem?.column ||
      columns.find(col => col.id === over.id)?.id ||
      columns[0]?.id;

    try {
      const name = (activeItem as any)?.name ?? (activeItem as any)?.company_name;
      // eslint-disable-next-line no-console
      console.info('[Drag] over', {
        id: String(active.id),
        name,
        fromColumn: activeColumn,
        overId: String(over.id),
        toColumn: overColumn,
      });
    } catch {}

    if (activeColumn !== overColumn) {
      // Only mutate data if onDataChange is provided
      if (onDataChange) {
        let newData = [...data];
        const activeIndex = newData.findIndex((item) => item.id === active.id);
        const overIndex = newData.findIndex((item) => item.id === over.id);

        newData[activeIndex].column = overColumn;
        newData = arrayMove(newData, activeIndex, overIndex);

        onDataChange(newData);
      }
    }

    onDragOver?.(event);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveCardId(null);

    onDragEnd?.(event);

    const { active, over } = event;

    if (!over || active.id === over.id) {
      return;
    }

    let newData = [...data];

    const oldIndex = newData.findIndex((item) => item.id === active.id);
    const newIndex = newData.findIndex((item) => item.id === over.id);

    newData = arrayMove(newData, oldIndex, newIndex);

    try {
      const activeItem = data.find((d) => d.id === active.id);
      const overItem = data.find((d) => d.id === over.id);
      const name = (activeItem as any)?.name ?? (activeItem as any)?.company_name;
      const toColumn = overItem?.column || columns.find(col => col.id === over.id)?.id;
      // eslint-disable-next-line no-console
      console.info('[Drag] end', {
        id: String(active.id),
        name,
        toColumn,
      });
    } catch {}

    onDataChange?.(newData);
  };

  const announcements: Announcements = {
    onDragStart({ active }) {
      const { name, column } = data.find((item) => item.id === active.id) ?? {};

      return `Picked up the card "${name}" from the "${column}" column`;
    },
    onDragOver({ active, over }) {
      const { name } = data.find((item) => item.id === active.id) ?? {};
      const newColumn = columns.find((column) => column.id === over?.id)?.name;

      return `Dragged the card "${name}" over the "${newColumn}" column`;
    },
    onDragEnd({ active, over }) {
      const { name } = data.find((item) => item.id === active.id) ?? {};
      const newColumn = columns.find((column) => column.id === over?.id)?.name;

      return `Dropped the card "${name}" into the "${newColumn}" column`;
    },
    onDragCancel({ active }) {
      const { name } = data.find((item) => item.id === active.id) ?? {};

      return `Cancelled dragging the card "${name}"`;
    },
  };

  return (
    <KanbanContext.Provider value={{ columns, data, activeCardId, selectedItems, selectAllColumns, totalByColumn }}>
      <DndContext
        accessibility={{ announcements }}
        collisionDetection={columnAwareCollision}
        onDragEnd={handleDragEnd}
        onDragOver={handleDragOver}
        onDragStart={handleDragStart}
        sensors={sensors}
        {...props}
      >
        <div
          className={cn(
            'grid size-full auto-cols-fr grid-flow-col gap-4',
            className
          )}
        >
          {columns.map((column) => children(column))}
        </div>
        {typeof window !== 'undefined' &&
          createPortal(
            <DragOverlay>
              <t.Out />
            </DragOverlay>,
            document.body
          )}
      </DndContext>
    </KanbanContext.Provider>
  );
};