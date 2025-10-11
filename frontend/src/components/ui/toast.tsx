import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { X, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastStatus = "info" | "loading" | "success" | "error";

type ToastOptions = {
  id?: string;
  title?: string;
  description?: string;
  status?: ToastStatus;
  duration?: number; // ms; undefined means rely on status defaults
};

type ToastItem = Required<Pick<ToastOptions, "id">> & Omit<ToastOptions, "id"> & { createdAt: number };

type ToastContextValue = {
  show: (opts: ToastOptions) => string;
  update: (id: string, opts: ToastOptions) => void;
  dismiss: (id: string) => void;
  // helpers
  loading: (description: string, opts?: Omit<ToastOptions, "status" | "description">) => string;
  success: (description: string, opts?: Omit<ToastOptions, "status" | "description">) => string;
  error: (description: string, opts?: Omit<ToastOptions, "status" | "description">) => string;
  toasts: ToastItem[];
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const show = useCallback((opts: ToastOptions) => {
    const id = opts.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const item: ToastItem = {
      id,
      title: opts.title,
      description: opts.description,
      status: opts.status ?? "info",
      duration: opts.duration,
      createdAt: Date.now(),
    };
    setToasts((prev) => [...prev, item]);
    return id;
  }, []);

  const update = useCallback((id: string, opts: ToastOptions) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, ...opts } as ToastItem : t)));
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loading = useCallback((description: string, opts?: Omit<ToastOptions, "status" | "description">) => {
    return show({ ...opts, status: "loading", description });
  }, [show]);

  const success = useCallback((description: string, opts?: Omit<ToastOptions, "status" | "description">) => {
    return show({ ...opts, status: "success", description });
  }, [show]);

  const error = useCallback((description: string, opts?: Omit<ToastOptions, "status" | "description">) => {
    return show({ ...opts, status: "error", description });
  }, [show]);

  // Auto-dismiss logic per toast based on status/duration
  useEffect(() => {
    const timers = toasts.map((t) => {
      // loading toasts do not auto-dismiss unless duration provided
      const defaultDuration = t.status === "loading" ? undefined : (t.status === "error" ? 3500 : 1600);
      const duration = typeof t.duration === "number" ? t.duration : defaultDuration;
      if (!duration) return null;
      const remaining = Math.max(0, t.createdAt + duration - Date.now());
      const timer = setTimeout(() => {
        setToasts((prev) => prev.filter((p) => p.id !== t.id));
      }, remaining);
      return timer;
    });
    return () => { timers.forEach((tmr) => tmr && clearTimeout(tmr)); };
  }, [toasts]);

  const value = useMemo<ToastContextValue>(() => ({ show, update, dismiss, loading, success, error, toasts }), [show, update, dismiss, loading, success, error, toasts]);

  return (
    <ToastContext.Provider value={value}>{children}</ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}

export function Toaster({ position = "top-right" as const }: { position?: "top-right" | "top-left" | "bottom-right" | "bottom-left" }) {
  const { toasts, dismiss } = useToast();
  const containerPosition = (
    position === "top-right" ? "top-4 right-4" :
    position === "top-left" ? "top-4 left-4" :
    position === "bottom-right" ? "bottom-4 right-4" :
    "bottom-4 left-4"
  );
  return (
    <div className={cn("fixed z-50 flex flex-col gap-2", containerPosition)}>
      {toasts.map((t) => (
        <ToastView key={t.id} item={t} onClose={() => dismiss(t.id)} />
      ))}
    </div>
  );
}

function ToastView({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  const icon = item.status === "loading" ? (
    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
  ) : item.status === "success" ? (
    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
  ) : item.status === "error" ? (
    <XCircle className="h-4 w-4 text-red-600" />
  ) : null;

  return (
    <div
      className={cn(
        "pointer-events-auto min-w-[260px] max-w-[360px] rounded-md border p-3 shadow-md bg-background text-foreground",
        item.status === "error" && "border-red-200",
        item.status === "success" && "border-emerald-200"
      )}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5">{icon}</div>
        <div className="flex-1 min-w-0">
          {item.title && <p className="m-0 text-sm font-medium">{item.title}</p>}
          {item.description && <p className="m-0 text-sm text-muted-foreground truncate">{item.description}</p>}
        </div>
        <button
          className="ml-2 inline-flex h-6 w-6 items-center justify-center rounded hover:bg-accent"
          aria-label="Close"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}


