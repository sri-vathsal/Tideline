let memoryId = '';

/** Anonymous per-browser workspace: projects and uploads belong to this id, no account needed. */
export function workspaceId(): string {
  const make = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  try {
    let id = localStorage.getItem('tapeline.workspace');
    if (!id) {
      id = make();
      localStorage.setItem('tapeline.workspace', id);
    }
    return id;
  } catch {
    if (!memoryId) memoryId = make();
    return memoryId;
  }
}

export const apiHeaders = () => ({ 'Content-Type': 'application/json', 'X-Workspace': workspaceId() });

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method || 'GET',
      headers: apiHeaders(),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new Error('Network problem — check your connection and try again.');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    if (!res.ok) throw new Error(`Server error (${res.status})`);
    throw new Error('The server sent an unexpected response.');
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error;
    throw new Error(msg || `Request failed (${res.status})`);
  }
  return data as T;
}
