import { auth } from './firebase';
export const API = (process.env.EXPO_PUBLIC_API_URL || 'https://api.myartiva.app').replace(/\/$/,'');
export class ApiError extends Error {
  status: number; code?: string; data?: any; retryAfter?: number;
  constructor(m: string, s: number, c?: string, data?: any) {
    super(m); this.status = s; this.code = c; this.data = data;
    const retry = Number(data?.retry_after ?? data?.details?.retry_after ?? data?.details?.retryAfterSeconds);
    if (Number.isFinite(retry) && retry > 0) this.retryAfter = retry;
  }
}
async function request(path: string, opts: { method?: string; body?: any; auth?: boolean; form?: boolean } = {}): Promise<any> {
  const headers: any = {};
  if (!opts.form) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false && auth?.currentUser) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(API + path, {
      method: opts.method || 'GET', headers,
      body: opts.body !== undefined ? (opts.form ? opts.body : JSON.stringify(opts.body)) : undefined,
      signal: ctl.signal,
    });
    const txt = await r.text(); let data: any = null;
    try { data = txt ? JSON.parse(txt) : null; } catch { data = { message: txt }; }
    if (!r.ok) throw new ApiError(data?.message || data?.error || `Request failed (${r.status})`, r.status, data?.code, data);
    return data;
  } finally { clearTimeout(t); }
}
export function api(path: string, opts: { method?: string; body?: any; auth?: boolean } = {}): Promise<any> {
  return request(path, opts);
}
// Multipart upload (ID document, photos). Field name is "file" on the backend.
export function apiUpload(path: string, file: { uri: string; name: string; type: string }): Promise<any> {
  const form = new FormData();
  form.append('file', file as any);
  return request(path, { method: 'POST', body: form, form: true });
}
export const enc = encodeURIComponent;
// Job photos arrive as https URLs (legacy) or signed relative API paths
// (/api/jobs/:id/photos/:index?exp=...). Image tags need absolute URLs.
export function resolvePhotoUrl(photo: any): string | null {
  if (typeof photo !== 'string' || !photo) return null;
  if (photo.startsWith('https://') || photo.startsWith('http://')) return photo;
  if (photo.startsWith('/')) return API + photo;
  return null;
}
