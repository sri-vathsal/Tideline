import supabase from './db-client.js';

const WS_RE = /^[A-Za-z0-9-]{8,64}$/;
const BUCKET = 'media';
const KINDS = ['video', 'image', 'audio'];
const COLS = 'id,name,kind,url,thumb,duration,width,height,size_bytes,is_stock,created_at';
const MAX_ITEMS = 80;

const workspace = (req) => {
  const ws = String(req.headers['x-workspace'] || '');
  return WS_RE.test(ws) ? ws : null;
};
const num = (v, min, max, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Workspace');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    const ws = workspace(req);

    if (req.method === 'GET') {
      let query = supabase.from('media').select(COLS);
      query = ws ? query.or(`is_stock.eq.true,owner.eq.${ws}`) : query.eq('is_stock', true);
      const { data, error } = await query.order('is_stock', { ascending: true }).order('id', { ascending: true });
      if (error) throw error;
      return res.status(200).json(data);
    }

    if (!ws) return res.status(400).json({ error: 'Missing workspace id' });
    const body = req.body || {};

    if (req.method === 'POST') {
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      const path = typeof body.storage_path === 'string' ? body.storage_path : '';
      if (!name) return res.status(400).json({ error: 'Media needs a name' });
      if (!KINDS.includes(body.kind)) return res.status(400).json({ error: 'Unsupported media type' });
      if (!path.startsWith(`${ws}/`) || path.includes('..')) return res.status(400).json({ error: 'Invalid storage path' });

      const { count, error: countError } = await supabase
        .from('media')
        .select('id', { count: 'exact', head: true })
        .eq('owner', ws);
      if (countError) throw countError;
      if ((count || 0) >= MAX_ITEMS) return res.status(400).json({ error: `Library limit reached (${MAX_ITEMS} uploads).` });

      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path);
      const thumb =
        typeof body.thumb === 'string' && body.thumb.startsWith('data:image/') && body.thumb.length < 90000
          ? body.thumb
          : null;
      const row = {
        owner: ws,
        name,
        kind: body.kind,
        url: urlData.publicUrl,
        storage_path: path,
        thumb,
        duration: num(body.duration, 0, 36000),
        width: Math.round(num(body.width, 0, 16384)),
        height: Math.round(num(body.height, 0, 16384)),
        size_bytes: Math.round(num(body.size_bytes, 0, 1e10)),
        is_stock: false,
      };
      const { data, error } = await supabase.from('media').insert(row).select(COLS).single();
      if (error) throw error;
      return res.status(201).json(data);
    }

    if (req.method === 'PUT' || req.method === 'DELETE') {
      const id = Number(body.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid media id' });
      const { data: existing, error: findError } = await supabase
        .from('media')
        .select('id,owner,is_stock,storage_path')
        .eq('id', id)
        .maybeSingle();
      if (findError) throw findError;
      if (!existing || existing.owner !== ws) return res.status(404).json({ error: 'Media not found in this workspace' });
      if (existing.is_stock) return res.status(403).json({ error: 'Stock media is read-only' });

      if (req.method === 'PUT') {
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
        if (!name) return res.status(400).json({ error: 'Name cannot be empty' });
        const { data, error } = await supabase.from('media').update({ name }).eq('id', id).select(COLS).single();
        if (error) throw error;
        return res.status(200).json(data);
      }

      if (existing.storage_path) {
        const { error: rmError } = await supabase.storage.from(BUCKET).remove([existing.storage_path]);
        if (rmError) console.error('Storage remove failed:', rmError.message);
      }
      const { error } = await supabase.from('media').delete().eq('id', id);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('API error:', err);
    return res.status(500).json({ error: err.message || 'Server error' });
  }
}
