import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, enc } from './api';
import { asList } from './theme';
import {
  Conversation, conversationFromJob, conversationFromServerRow,
  sortConversations, parseLastSeen,
} from './rules';

// Inbox: GET /api/chat/conversations (server unread/preview/typing) once
// the chat backend is deployed. On 404 (backend not deployed yet) it
// falls back to deriving from GET /api/jobs plus each matched job's
// messages, capped at the 30 most recently updated matched jobs, with
// truncation reported so the screen can say so honestly.
export const MAX_CONVERSATIONS = 30;
const LAST_SEEN_KEY = 'artiva_chat_last_seen_v1';

export async function getLastSeen(): Promise<Record<string, number>> {
  try { return parseLastSeen(await AsyncStorage.getItem(LAST_SEEN_KEY)); }
  catch { return {}; }
}
export async function markChatSeen(jobId: string): Promise<void> {
  try {
    const seen = await getLastSeen();
    seen[jobId] = Date.now();
    await AsyncStorage.setItem(LAST_SEEN_KEY, JSON.stringify(seen));
  } catch { /* unread badge is best-effort local state */ }
}

export interface InboxResult {
  conversations: Conversation[];
  names: Record<string, string>;
  truncated: boolean;
  totalUnread: number;
}

/** Mark counterpart messages read on the server (real receipts) and
 *  locally. A 404 means the chat backend is not deployed yet: local
 *  last-seen still clears the badge on this device, nothing is faked. */
export async function markChatRead(jobId: string): Promise<void> {
  markChatSeen(jobId);
  try {
    await api(`/api/chat/job/${enc(jobId)}/read`, { method: 'POST', body: {} });
  } catch { /* not deployed yet or offline; next open retries */ }
}

export async function loadInbox(uid: string): Promise<InboxResult> {
  try {
    const res = await api('/api/chat/conversations?limit=50');
    const data = res?.data || res;
    const conversations = (asList(data?.conversations))
      .map((row: any) => conversationFromServerRow(row, uid))
      .filter(Boolean) as Conversation[];
    const names: Record<string, string> = {};
    conversations.forEach((c) => {
      if (c.counterpartId && c.counterpartName) names[c.counterpartId] = c.counterpartName;
    });
    return {
      conversations: sortConversations(conversations),
      names,
      truncated: data?.truncated === true || data?.has_more === true,
      totalUnread: Math.max(0, Number(data?.total_unread) || 0),
    };
  } catch (e: any) {
    if (e?.status !== 404) throw e;
    // Chat backend not deployed yet: derived inbox below.
  }
  const jobsRes = await api('/api/jobs?limit=100');
  const jobs = asList(jobsRes)
    .filter((j: any) => (j.clientId || j.client_id) && (j.artisanId || j.artisan_id))
    .sort((a: any, b: any) =>
      String(b.updated_at || b.updatedAt || b.created_at || b.createdAt || '')
        .localeCompare(String(a.updated_at || a.updatedAt || a.created_at || a.createdAt || '')));
  const truncated = jobs.length > MAX_CONVERSATIONS;
  const page = jobs.slice(0, MAX_CONVERSATIONS);
  const lastSeen = await getLastSeen();

  const conversations = (await Promise.all(page.map(async (job: any) => {
    const jobId = String(job.id || job.job_id);
    let messages: any[] = [];
    try {
      const res = await api(`/api/chat/job/${enc(jobId)}?limit=100`);
      messages = asList(res?.data?.messages || res?.messages || res);
    } catch { messages = []; }
    return conversationFromJob(job, messages, uid, lastSeen[jobId] || null);
  }))).filter(Boolean) as Conversation[];

  // Counterpart names: artisan profiles are public, client names are not
  // exposed by the API, so clients show by role. Never invent a name.
  const names: Record<string, string> = {};
  const artisanIds = [...new Set(conversations
    .filter((c) => c.counterpartRole === 'artisan' && c.counterpartId)
    .map((c) => c.counterpartId as string))];
  await Promise.all(artisanIds.map(async (id) => {
    try {
      const res = await api(`/api/artisans/${enc(id)}`);
      const a = res?.data?.artisan || res?.artisan || res?.data || res;
      const name = a?.name || a?.displayName || a?.fullName;
      if (name) names[id] = String(name);
    } catch { /* role label fallback */ }
  }));

  const sorted = sortConversations(conversations);
  return {
    conversations: sorted,
    names,
    truncated,
    totalUnread: sorted.reduce((sum, c) => sum + c.unread, 0),
  };
}
