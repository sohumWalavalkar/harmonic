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

// DEPRECATED: Use jobs API instead for optimistic UI with persistence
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

// DEPRECATED: Use enqueueBulkMoveCompanies instead for optimistic UI with persistence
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

// DEPRECATED: Use enqueueMoveAllCompanies instead for optimistic UI with persistence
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

// Jobs API
export interface EnqueueMovePayload {
    company_id: number;
    to_collection_id: string;
}

export interface EnqueueResponse {
    job_id: number;
    status: 'queued';
}

export type JobStatus = 'pending' | 'processing' | 'done' | 'failed';

export interface JobStatusResponse {
    id: number;
    status: JobStatus;
    error?: string;
}

export async function enqueueMoveCompany(payload: EnqueueMovePayload): Promise<EnqueueResponse> {
    try {
        const response = await axios.post(`${BASE_URL}/jobs`, {
            action: 'MOVE_COMPANY',
            payload,
        });
        return response.data;
    } catch (error) {
        console.error('Error enqueuing job:', error);
        throw error;
    }
}

export interface EnqueueBulkMovePayload {
    company_ids: number[];
    to_collection_id: string;
}

export interface EnqueueMoveAllPayload {
    from_collection_id: string;
    to_collection_id: string;
}

export async function getJobStatus(jobId: number): Promise<JobStatusResponse> {
    try {
        const response = await axios.get(`${BASE_URL}/jobs/${jobId}`);
        return response.data;
    } catch (error) {
        console.error('Error fetching job status:', error);
        throw error;
    }
}

export async function enqueueBulkMoveCompanies(payload: EnqueueBulkMovePayload): Promise<EnqueueResponse> {
    try {
        const response = await axios.post(`${BASE_URL}/jobs`, {
            action: 'BULK_MOVE_COMPANIES',
            payload,
        });
        return response.data;
    } catch (error) {
        console.error('Error enqueuing bulk move job:', error);
        throw error;
    }
}

export async function enqueueMoveAllCompanies(payload: EnqueueMoveAllPayload): Promise<EnqueueResponse> {
    try {
        const response = await axios.post(`${BASE_URL}/jobs`, {
            action: 'MOVE_ALL_COMPANIES',
            payload,
        });
        return response.data;
    } catch (error) {
        console.error('Error enqueuing move all job:', error);
        throw error;
    }
}