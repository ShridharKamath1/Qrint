const TOKEN_KEY = 'qrint_owner_token';

/**
 * Base URL for the Qrint backend API.
 * - In local dev (unset): empty string, so requests go through Vite's `/api` proxy.
 * - In production (Render Static Site): set VITE_API_URL=https://your-api.onrender.com
 */
export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchAuthenticatedFileBlob(
  fileUrl: string,
  download = false
): Promise<{ blob: Blob; blobUrl: string; contentType: string }> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const resolved = resolveApiUrl(fileUrl);
  const url = download ? `${resolved}${resolved.includes('?') ? '&' : '?'}download=1` : resolved;
  const res = await fetch(url, { headers });

  if (!res.ok) {
    let message = `Failed to load file (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  return { blob, blobUrl, contentType: blob.type || 'application/octet-stream' };
}

export async function downloadAuthenticatedFile(fileUrl: string, fileName: string): Promise<void> {
  const { blobUrl } = await fetchAuthenticatedFileBlob(fileUrl, true);
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName || 'document';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  }
}

export async function apiRequest<T = unknown>(
  url: string,
  options: RequestInit & { auth?: boolean } = {}
): Promise<T> {
  const { auth = false, headers: rawHeaders, body, ...rest } = options;
  const headers = new Headers(rawHeaders);

  if (auth) {
    const token = getStoredToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(url), { ...rest, headers, body });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || 'Unexpected server response' };
  }

  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}
