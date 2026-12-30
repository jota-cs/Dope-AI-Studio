function isLocalhostHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

function shouldIgnoreConfiguredUrl(configured: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(configured);
    return (
      isLocalhostHost(parsed.hostname) &&
      !isLocalhostHost(window.location.hostname)
    );
  } catch {
    return false;
  }
}

function resolveDefaultApiUrl(): string {
  const configured = import.meta.env.VITE_API_URL?.trim();
  if (configured && !shouldIgnoreConfiguredUrl(configured)) {
    return configured.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    const { protocol, hostname, port } = window.location;
    // Quando servido integrado pelo Express (produção/LAN), usa mesma origem (sem CORS)
    if (import.meta.env.PROD || (port !== '5173' && port !== '4173')) {
      return '';
    }
    // Em modo dev no Vite (:5173), aponta para a porta 3000 do mesmo host acessado na rede
    return `${protocol}//${hostname}:3000`;
  }
  return 'http://localhost:3000';
}

export const API_URL: string = resolveDefaultApiUrl();

export function resolveApiUrl(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) {
    return endpoint;
  }
  const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return API_URL ? `${API_URL}${normalized}` : normalized;
}

function getAuthHeaders(includeJsonContentType: boolean): Record<string, string> {
  const token = localStorage.getItem('@GeraEntretenimento:token');
  const headers: Record<string, string> = {};

  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  return headers;
}

export class ApiError extends Error {
  readonly status: number;
  readonly logs?: string[];

  constructor(message: string, status: number, logs?: string[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.logs = logs;
  }
}

interface ParsedErrorPayload {
  message: string;
  logs?: string[];
}

async function extractErrorPayload(
  response: Response,
  fallback: string,
): Promise<ParsedErrorPayload> {
  try {
    const data: unknown = await response.json();
    if (typeof data === 'object' && data !== null) {
      const record = data as Record<string, unknown>;
      const logs = Array.isArray(record.logs)
        ? record.logs.filter((line): line is string => typeof line === 'string')
        : undefined;
      if (typeof record.message === 'string' && record.message.trim().length > 0) {
        return { message: record.message, logs };
      }
      if (typeof record.error === 'string' && record.error.trim().length > 0) {
        return { message: record.error, logs };
      }
      if (logs && logs.length > 0) {
        return { message: `${fallback} (HTTP ${response.status})`, logs };
      }
    }
  } catch {
    // Corpo não é JSON válido; mantém fallback abaixo.
  }

  return { message: `${fallback} (HTTP ${response.status})` };
}

export const api = {
  async get<T>(endpoint: string): Promise<T> {
    const response = await fetch(resolveApiUrl(endpoint), {
      method: 'GET',
      headers: getAuthHeaders(false),
    });

    if (!response.ok) {
      const err = await extractErrorPayload(response, 'Erro ao buscar dados.');
      throw new ApiError(err.message, response.status, err.logs);
    }

    return (await response.json()) as T;
  },

  async post<T>(endpoint: string, body: unknown): Promise<T> {
    const response = await fetch(resolveApiUrl(endpoint), {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const err = await extractErrorPayload(response, 'Erro ao processar requisição.');
      throw new ApiError(err.message, response.status, err.logs);
    }

    return (await response.json()) as T;
  },

  async postForm<T>(endpoint: string, formData: FormData): Promise<T> {
    const response = await fetch(resolveApiUrl(endpoint), {
      method: 'POST',
      headers: getAuthHeaders(false),
      body: formData,
    });

    if (!response.ok) {
      const err = await extractErrorPayload(response, 'Erro ao enviar arquivo.');
      throw new ApiError(err.message, response.status, err.logs);
    }

    return (await response.json()) as T;
  },

  async delete<T>(endpoint: string): Promise<T> {
    const response = await fetch(resolveApiUrl(endpoint), {
      method: 'DELETE',
      headers: getAuthHeaders(false),
    });

    if (!response.ok) {
      const err = await extractErrorPayload(response, 'Erro ao excluir recurso.');
      throw new ApiError(err.message, response.status, err.logs);
    }

    return (await response.json()) as T;
  },

  async postBlob(endpoint: string, body: unknown): Promise<Blob> {
    const response = await fetch(resolveApiUrl(endpoint), {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const err = await extractErrorPayload(response, 'Erro ao gerar mídia binária.');
      throw new ApiError(err.message, response.status, err.logs);
    }

    return response.blob();
  },
};
