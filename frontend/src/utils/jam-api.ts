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