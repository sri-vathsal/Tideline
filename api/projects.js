import supabase from './db-client.js';

const WS_RE = /^[A-Za-z0-9-]{8,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FPS = [24, 25, 30, 50, 60];
const COLS = 'id,name,width,height,fps,aspect,duration,timeline,is_template,created_at,updated_at';
const MAX_PROJECTS = 60;

const workspace = (req) => {
  const ws = String(req.headers['x-workspace'] || '');
  return WS_RE.test(ws) ? ws : null;
};
const cleanName = (v) => (typeof v === 'string' ? v.trim().slice(0, 80) : '');
const cleanDim = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 16 && n <= 4096 ? n : null;
};
function cleanTimeline(t) {
  if (!t || typeof t !== 'object') return null;
  const { tracks, clips, markers } = t;
  if (!Array.isArray(tracks) || !Array.isArray(clips)) return null;
  if (tracks.length > 40 || clips.length > 600) return null;
  return { tracks, clips, markers: Array.isArray(markers) ? markers.slice(0, 200) : [] };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Workspace');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    const ws = workspace(req);

    if (req.method === 'GET') {
      const id = req.query.id;
      if (id) {
        if (!UUID_RE.test(String(id))) return res.status(404).json({ error: 'Project not found' });
        const { data, error } = await supabase.from('projects').select(`${COLS},owner`).eq('id', id).maybeSingle();
        if (error) throw error;
        if (!data || (!data.is_template && data.owner !== ws)) {
          return res.status(404).json({ error: 'Project not found in this workspace' });
        }
        const { owner: _owner, ...rest } = data;
        return res.status(200).json(rest);
      }
      let query = supabase.from('projects').select(COLS);
      query = ws ? query.or(`is_template.eq.true,owner.eq.${ws}`) : query.eq('is_template', true);
      const { data, error } = await query
        .order('is_template', { ascending: false })
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json(data);
    }

    if (!ws) return res.status(400).json({ error: 'Missing workspace id' });
    const body = req.body || {};

    if (req.method === 'POST') {
      const { count, error: countError } = await supabase
        .from('projects')
        .select('id', { count: 'exact', head: true })
        .eq('owner', ws);
      if (countError) throw countError;
      if ((count || 0) >= MAX_PROJECTS) {
        return res.status(400).json({ error: `Workspace limit reached (${MAX_PROJECTS} projects). Delete one first.` });
      }

      const name = cleanName(body.name);
      let row;
      if (body.from_id) {
        if (!UUID_RE.test(String(body.from_id))) return res.status(400).json({ error: 'Invalid source project' });
        const { data: src, error } = await supabase.from('projects').select('*').eq('id', body.from_id).maybeSingle();
        if (error) throw error;
        if (!src || (!src.is_template && src.owner !== ws)) return res.status(404).json({ error: 'Source project not found' });
        row = {
          owner: ws,
          name: name || `${src.name} copy`.slice(0, 80),
          width: src.width,
          height: src.height,
          fps: src.fps,
          aspect: src.aspect,
          duration: src.duration,
          timeline: src.timeline,
          is_template: false,
        };
      } else {
        if (!name) return res.status(400).json({ error: 'Give the project a name' });
        const width = cleanDim(body.width);
        const height = cleanDim(body.height);
        const fps = Number(body.fps);
        if (!width || !height) return res.status(400).json({ error: 'Invalid frame size' });
        if (!FPS.includes(fps)) return res.status(400).json({ error: 'Unsupported frame rate' });
        row = {
          owner: ws,
          name,
          width,
          height,
          fps,
          aspect: typeof body.aspect === 'string' ? body.aspect.slice(0, 12) : `${width}:${height}`,
          duration: 0,
          timeline: cleanTimeline(body.timeline) || { tracks: [], clips: [], markers: [] },
          is_template: false,
        };
      }
      const { data, error } = await supabase.from('projects').insert(row).select(COLS).single();
      if (error) throw error;
      return res.status(201).json(data);
    }

    if (req.method === 'PUT' || req.method === 'DELETE') {
      const id = String(body.id || '');
      if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Invalid project id' });
      const { data: existing, error: findError } = await supabase
        .from('projects')
        .select('id,owner,is_template')
        .eq('id', id)
        .maybeSingle();
      if (findError) throw findError;
      if (!existing || existing.owner !== ws) return res.status(404).json({ error: 'Project not found in this workspace' });
      if (existing.is_template) return res.status(403).json({ error: 'Templates are read-only' });

      if (req.method === 'DELETE') {
        const { error } = await supabase.from('projects').delete().eq('id', id);
        if (error) throw error;
        return res.status(200).json({ ok: true });
      }

      const patch = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) {
        const name = cleanName(body.name);
        if (!name) return res.status(400).json({ error: 'Name cannot be empty' });
        patch.name = name;
      }
      if (body.timeline !== undefined) {
        const timeline = cleanTimeline(body.timeline);
        if (!timeline) return res.status(400).json({ error: 'Invalid timeline' });
        patch.timeline = timeline;
      }
      if (body.duration !== undefined) {
        const d = Number(body.duration);
        patch.duration = Number.isFinite(d) ? Math.min(Math.max(d, 0), 86400) : 0;
      }
      if (body.width !== undefined || body.height !== undefined) {
        const width = cleanDim(body.width);
        const height = cleanDim(body.height);
        if (!width || !height) return res.status(400).json({ error: 'Invalid frame size' });
        patch.width = width;
        patch.height = height;
      }
      if (body.fps !== undefined) {
        const fps = Number(body.fps);
        if (!FPS.includes(fps)) return res.status(400).json({ error: 'Unsupported frame rate' });
        patch.fps = fps;
      }
      if (typeof body.aspect === 'string') patch.aspect = body.aspect.slice(0, 12);

      const { data, error } = await supabase.from('projects').update(patch).eq('id', id).select(COLS).single();
      if (error) throw error;
      return res.status(200).json(data);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('API error:', err);
    return res.status(500).json({ error: err.message || 'Server error' });
  }
}
