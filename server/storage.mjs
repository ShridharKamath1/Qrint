import 'dotenv/config';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'qrint-uploads';

let supabaseClient = null;

export function isStorageConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;

  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceKey) {
    throw new Error(
      'Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the backend.'
    );
  }

  supabaseClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return supabaseClient;
}

export function assertSafeStoragePath(objectPath) {
  if (!objectPath || typeof objectPath !== 'string') {
    throw new Error('Invalid storage path.');
  }
  const normalized = path.posix.normalize(objectPath.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('..') || normalized.includes('/../')) {
    throw new Error('Unsafe storage path rejected.');
  }
  return normalized;
}

export async function uploadFileBuffer(objectPath, buffer, contentType) {
  const safePath = assertSafeStoragePath(objectPath);
  const client = getSupabaseClient();

  const { error } = await client.storage.from(SUPABASE_BUCKET).upload(safePath, buffer, {
    contentType: contentType || 'application/octet-stream',
    upsert: false,
    cacheControl: 'private, max-age=0',
  });

  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }

  return safePath;
}

export async function downloadFileBuffer(objectPath) {
  const safePath = assertSafeStoragePath(objectPath);
  const client = getSupabaseClient();

  const { data, error } = await client.storage.from(SUPABASE_BUCKET).download(safePath);

  if (error) {
    const status = error.statusCode || error.status;
    if (status === 404 || /not found/i.test(error.message || '')) {
      const notFoundErr = new Error('File is no longer available in storage.');
      notFoundErr.code = 'STORAGE_NOT_FOUND';
      throw notFoundErr;
    }
    throw new Error(`Supabase Storage download failed: ${error.message}`);
  }

  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function deleteStorageObjects(objectPaths) {
  const uniquePaths = [
    ...new Set(
      (objectPaths || [])
        .filter((p) => typeof p === 'string' && p.trim().length > 0)
        .map((p) => {
          try {
            return assertSafeStoragePath(p);
          } catch {
            return null;
          }
        })
        .filter(Boolean)
    ),
  ];

  if (uniquePaths.length === 0) return { deleted: 0 };

  const client = getSupabaseClient();
  const chunkSize = 100;
  let deleted = 0;

  for (let i = 0; i < uniquePaths.length; i += chunkSize) {
    const chunk = uniquePaths.slice(i, i + chunkSize);
    const { error } = await client.storage.from(SUPABASE_BUCKET).remove(chunk);
    if (error) {
      throw new Error(`Supabase Storage delete failed: ${error.message}`);
    }
    deleted += chunk.length;
  }

  return { deleted };
}

/**
 * Recursively lists all objects inside the private Supabase Storage bucket.
 * Handles folder nesting such as `orders/<shopId>/<orderId>/<file>`.
 */
export async function listAllStorageObjects(prefix = '') {
  const client = getSupabaseClient();
  const results = [];
  const limit = 1000;
  let offset = 0;

  while (true) {
    const { data, error } = await client.storage.from(SUPABASE_BUCKET).list(prefix, {
      limit,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });

    if (error) {
      throw new Error(`Supabase Storage list failed: ${error.message}`);
    }

    if (!data || data.length === 0) break;

    for (const entry of data) {
      if (!entry.name || entry.name === '.emptyFolderPlaceholder') continue;
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;

      // In Supabase Storage list(), folders have id === null and no metadata
      if (entry.id === null || !entry.metadata) {
        const nested = await listAllStorageObjects(fullPath);
        results.push(...nested);
      } else {
        results.push({
          stored_name: fullPath,
          file_size: Number(entry.metadata.size || 0),
          modified_at: entry.updated_at || entry.created_at || new Date().toISOString(),
        });
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return results;
}
