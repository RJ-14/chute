const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function rowToSkill(r) {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    appName: r.app_name,
    platform: r.platform,
    category: r.category,
    description: r.description,
    instructions: r.instructions,
    shortcuts: JSON.parse(r.shortcuts_json || '[]'),
    uiHints: JSON.parse(r.ui_hints_json || '[]'),
    author: r.author,
    version: r.version,
    enabled: true,
    source: 'community',
    downloads: Number(r.downloads || 0),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/' && request.method === 'GET') {
      return jsonResponse({
        service: 'Chute Community Skill Hub',
        website: 'https://chute.omnisyncfi.nl',
        endpoints: ['GET /api/skills', 'POST /api/skills', 'POST /api/skills/:id/install'],
      });
    }

    // GET /api/skills?q=&category=&platform=
    if (pathname === '/api/skills' && request.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const category = (url.searchParams.get('category') || '').trim().toLowerCase();
      const platform = (url.searchParams.get('platform') || '').trim().toLowerCase();

      const where = [];
      const params = [];
      if (category && category !== 'all') {
        where.push('LOWER(category) = ?');
        params.push(category);
      }
      if (platform && platform !== 'all') {
        where.push("(LOWER(platform) = 'all' OR LOWER(platform) = ?)");
        params.push(platform);
      }
      if (q) {
        where.push('(LOWER(name) LIKE ? OR LOWER(app_name) LIKE ? OR LOWER(description) LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like);
      }

      const sql = `SELECT * FROM community_skills ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY downloads DESC, updated_at DESC LIMIT 60`;
      const res = await env.SKILLS_DB.prepare(sql).bind(...params).all();
      return jsonResponse({ skills: (res.results || []).map(rowToSkill) });
    }

    // POST /api/skills — publish a community skill
    if (pathname === '/api/skills' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      const name = String(body.name || '').trim().slice(0, 80);
      const appName = String(body.appName || '').trim().slice(0, 60);
      const description = String(body.description || '').trim().slice(0, 280);
      const instructions = String(body.instructions || '').trim().slice(0, 2400);
      if (!name || !appName || !instructions) {
        return jsonResponse({ error: 'name, appName, and instructions are required' }, 400);
      }

      const validPlatforms = new Set(['all', 'win32', 'darwin', 'linux']);
      const validCategories = new Set(['creative', 'browser', 'game', 'productivity', 'dev', 'other']);
      const platform = validPlatforms.has(body.platform) ? body.platform : 'all';
      const category = validCategories.has(body.category) ? body.category : 'productivity';
      const shortcuts = Array.isArray(body.shortcuts) ? body.shortcuts.slice(0, 25) : [];
      const uiHints = Array.isArray(body.uiHints) ? body.uiHints.slice(0, 20) : [];
      const author = String(body.author || 'Community').trim().slice(0, 48) || 'Community';
      const version = String(body.version || '1.0.0').trim().slice(0, 20);

      const id = `hub-${crypto.randomUUID().slice(0, 12)}`;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
      const now = Date.now();

      await env.SKILLS_DB.prepare(
        `INSERT INTO community_skills (id, slug, name, app_name, platform, category, description, instructions, shortcuts_json, ui_hints_json, author, version, downloads, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
        .bind(
          id,
          slug,
          name,
          appName,
          platform,
          category,
          description || `Community skill for ${appName}`,
          instructions,
          JSON.stringify(shortcuts),
          JSON.stringify(uiHints),
          author,
          version,
          now,
          now,
        )
        .run();

      return jsonResponse(
        {
          skill: {
            id,
            slug,
            name,
            appName,
            platform,
            category,
            description: description || `Community skill for ${appName}`,
            instructions,
            shortcuts,
            uiHints,
            author,
            version,
            enabled: true,
            source: 'community',
            downloads: 1,
            createdAt: now,
            updatedAt: now,
          },
        },
        201,
      );
    }

    // POST /api/skills/:id/install — increment download counter
    const installMatch = pathname.match(/^\/api\/skills\/([^/]+)\/install$/);
    if (installMatch && request.method === 'POST') {
      const id = decodeURIComponent(installMatch[1]);
      await env.SKILLS_DB.prepare('UPDATE community_skills SET downloads = downloads + 1 WHERE id = ?')
        .bind(id)
        .run();
      return jsonResponse({ ok: true, id });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },
};
