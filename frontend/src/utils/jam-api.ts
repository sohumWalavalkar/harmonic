import axios from 'axios';

export interface ICompany {
    id: number;
    company_name: string;
    liked: boolean;
    favorited?: boolean;
    status?: string | null;
    engagement?: string | null;
    company_type?: string | null;
    industry?: string | null;
}

export interface ICollection {
    id: string;
    collection_name: string;
    companies: ICompany[];
    total: number;
}

export interface ICompanyBatchResponse {
    companies: ICompany[];
    total?: number;
}

const BASE_URL = 'http://localhost:8000';

export interface JobStatus {
    id: string;
    status: 'queued' | 'processing' | 'completed' | 'failed' | string;
    operation: string;
    progress: number;
    total: number;
    error_message?: string;
}

export async function getCompanies(offset?: number, limit?: number, q?: string): Promise<ICompanyBatchResponse> {
    try {
        const response = await axios.get(`${BASE_URL}/companies`, {
            params: {
                offset,
                limit,
                q,
            },
        });
        return response.data;
    } catch (error) {
        console.error('Error fetching companies:', error);
        throw error;
    }
}

export async function getCollectionsById(
    id: string,
    offset?: number,
    limit?: number,
    q?: string,
    signal?: AbortSignal,
): Promise<ICollection> {
    try {
        const response = await axios.get(`${BASE_URL}/collections/${id}`, {
            params: {
                offset,
                limit,
                q,
            },
            signal,
        });
        return response.data;
    } catch (error) {
        console.error('Error fetching companies:', error);
        throw error;
    }
}

export async function getCollectionsMetadata(): Promise<ICollection[]> {
    try {
        const response = await axios.get(`${BASE_URL}/collections`);
        return response.data;
    } catch (error) {
        console.error('Error fetching companies:', error);
        throw error;
    }
}

export interface CompanyLabelsUpdatePayload {
    favorited?: boolean;
    status?: string | null;
    engagement?: string | null;
    company_type?: string | null;
    industry?: string | null;
}

export async function updateCompanyLabels(companyId: number, payload: CompanyLabelsUpdatePayload): Promise<ICompany> {
    try {
        const response = await axios.patch(`${BASE_URL}/companies/${companyId}/labels`, payload);
        return response.data;
    } catch (error) {
        console.error('Error updating company labels:', error);
        throw error;
    }
}

// TODO: Implement these functions when backend supports them
export async function moveCompanyToCollection(companyId: number, collectionId: string): Promise<void> {
    try {
        await axios.post(`${BASE_URL}/companies/${companyId}/move`, {
            collection_id: collectionId
        });
    } catch (error) {
        console.error('Error moving company:', error);
        throw error;
    }
}

export async function moveCompaniesToCollection(companyIds: number[], collectionId: string): Promise<void> {
    try {
        await axios.post(`${BASE_URL}/companies/bulk-move`, {
            company_ids: companyIds,
            collection_id: collectionId
        });
    } catch (error) {
        console.error('Error moving companies:', error);
        throw error;
    }
}

export async function moveAllInCollection(sourceCollectionId: string, targetCollectionId: string): Promise<{ moved: number }> {
    try {
        const response = await axios.post(`${BASE_URL}/collections/${sourceCollectionId}/move-all`, {
            target_collection_id: targetCollectionId,
        });
        return response.data;
    } catch (error) {
        console.error('Error moving all companies in collection:', error);
        throw error;
    }
}

// Async job-based APIs
export async function startBulkMoveJob(companyIds: number[], collectionId: string): Promise<JobStatus> {
    try {
        const response = await axios.post(`${BASE_URL}/companies/bulk-move-async`, {
            company_ids: companyIds,
            collection_id: collectionId,
        });
        return response.data;
    } catch (error) {
        console.error('Error starting bulk move job:', error);
        throw error;
    }
}

export async function startMoveAllJob(sourceCollectionId: string, targetCollectionId: string): Promise<JobStatus> {
    try {
        const response = await axios.post(`${BASE_URL}/collections/${sourceCollectionId}/move-all-async`, {
            target_collection_id: targetCollectionId,
        });
        return response.data;
    } catch (error) {
        console.error('Error starting move-all job:', error);
        throw error;
    }
}

export async function getJobStatus(jobId: string): Promise<JobStatus> {
    try {
        // Prefer companies endpoint; fallback to collections if not found
        const response = await axios.get(`${BASE_URL}/companies/jobs/${jobId}`);
        return response.data as JobStatus;
    } catch (error: any) {
        if (error?.response?.status === 404) {
            const alt = await axios.get(`${BASE_URL}/collections/jobs/${jobId}`);
            return alt.data as JobStatus;
        }
        console.error('Error fetching job status:', error);
        throw error;
    }
}