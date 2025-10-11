import { useCallback, useEffect, useState } from "react";

export type StatusLabel =
  | "contacted"
  | "responded"
  | "meeting-scheduled"
  | "in-progress"
  | "on-hold"
  | "closed";

export type EngagementLabel = "hot-lead" | "warm-lead" | "cold-lead" | "follow-up";

export type CompanyTypeLabel = "startup" | "enterprise" | "sme" | "nonprofit";

export type IndustryLabel =
  | "tech"
  | "finance"
  | "healthcare"
  | "retail"
  | "manufacturing";

export interface CompanyLabels {
  favorited: boolean;
  status: StatusLabel | null;
  engagement: EngagementLabel | null;
  companyType: CompanyTypeLabel | null;
  industry: IndustryLabel | null;
}

export const STATUS_OPTIONS: StatusLabel[] = [
  "contacted",
  "responded",
  "meeting-scheduled",
  "in-progress",
  "on-hold",
  "closed",
];

export const ENGAGEMENT_OPTIONS: EngagementLabel[] = [
  "hot-lead",
  "warm-lead",
  "cold-lead",
  "follow-up",
];

export const COMPANY_TYPE_OPTIONS: CompanyTypeLabel[] = [
  "startup",
  "enterprise",
  "sme",
  "nonprofit",
];

export const INDUSTRY_OPTIONS: IndustryLabel[] = [
  "tech",
  "finance",
  "healthcare",
  "retail",
  "manufacturing",
];

type LabelsByCompanyId = Record<string, CompanyLabels>;

const STORAGE_KEY = "companyLabels";

function readFromStorage(): LabelsByCompanyId {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as LabelsByCompanyId;
  } catch {
    return {};
  }
}

function writeToStorage(value: LabelsByCompanyId) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // ignore
  }
}

const defaultLabels: CompanyLabels = {
  favorited: false,
  status: null,
  engagement: null,
  companyType: null,
  industry: null,
};

export function useCompanyLabels() {
  const [labelsById, setLabelsById] = useState<LabelsByCompanyId>({});

  useEffect(() => {
    setLabelsById(readFromStorage());
  }, []);

  useEffect(() => {
    writeToStorage(labelsById);
  }, [labelsById]);

  const getLabels = useCallback((companyId: string): CompanyLabels => {
    return labelsById[companyId] ?? defaultLabels;
  }, [labelsById]);

  const setLabels = useCallback((companyId: string, updates: Partial<CompanyLabels>) => {
    setLabelsById(prev => {
      const current = prev[companyId] ?? defaultLabels;
      const next = { ...current, ...updates };
      return { ...prev, [companyId]: next };
    });
  }, []);

  const toggleFavorited = useCallback((companyId: string) => {
    setLabelsById(prev => {
      const current = prev[companyId] ?? defaultLabels;
      const next = { ...current, favorited: !current.favorited };
      return { ...prev, [companyId]: next };
    });
  }, []);

  return {
    labelsById,
    getLabels,
    setLabels,
    toggleFavorited,
    statusOptions: STATUS_OPTIONS,
    engagementOptions: ENGAGEMENT_OPTIONS,
    companyTypeOptions: COMPANY_TYPE_OPTIONS,
    industryOptions: INDUSTRY_OPTIONS,
  };
}


