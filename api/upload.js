import supabase from './db-client.js';

const WS_RE = /^[A-Za-z0-9-]{8,64}$/;
const BUCKET = 'media';
const MAX_BYTES = 50 * 1024 * 1024;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Workspace');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const ws = String(req.headers['x-workspace'] || '');
    if (!WS_RE.test(ws)) return res.status(400).json({ error: 'Missing workspace id' });

    const { fileName, contentType, size } = req.body || {};
    if (typeof contentType !== 'string' || !/^(video|image|audio)\//.test(contentType)) {
      return res.status(400).json({ error: 'Only video, image and audio files can be uploaded' });
    }
    const bytes = Number(size);
    if (!(bytes > 0) || bytes > MAX_BYTES) {
      return res.status(400).json({ error: 'Files must be 50 MB or smaller' });
    }
    const safe =
      String(fileName || 'file')
        .normalize('NFKD')
        .replace(/[^A-Za-z0-9._-]+/g, '-')
        .slice(-80) || 'file';
    const path = `${ws}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;

    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error) throw error;
    return res.status(200).json({ path, signedUrl: data.signedUrl, token: data.token });
  } catch (err) {
    console.error('API error:', err);
    return res.status(500).json({ error: err.message || 'Server error' });
  }
}
