const modes = new Set(['wide', 'pair', 'triple', 'mobile', 'compact'])
const validInt = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi

async function authorized(request, digest) {
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) return false
  const supplied = request.headers.get('Authorization') ?? ''
  if (!/^Bearer [a-f0-9]{64}$/.test(supplied)) return false
  const actual = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(supplied.slice(7))))
  let diff = 0
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ parseInt(digest.slice(i*2, i*2+2), 16)
  return diff === 0
}

export async function artwork(request, env, reply, readJson) {
  const db = env.NOTES_DB
  const read = async () => {
    const { results } = await db.prepare('SELECT art, layout, x, y, zoom, rotation FROM artwork_positions').bind().all()
    return reply({ positions: results })
  }
  if (request.method === 'GET') return read()
  if (request.method !== 'POST') return reply({ error: '不支持该请求。' }, 405)
  if (!await authorized(request, env.ARTWORK_ADMIN_SHA256)) return reply({ error: '管理密钥无效，请使用本人的密钥。' }, 401)
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) return reply({ error: '请使用 JSON。' }, 415)
  let data
  try { data = await readJson(request) } catch { return reply({ error: '请求内容无效。' }, 400) }
  if (data?.action === 'login') return read()
  const { art, layout, x, y, zoom, rotation = 0, action } = data ?? {}
  if (typeof art !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(art) || !modes.has(layout)) return reply({ error: '活动或尺寸无效。' }, 400)
  if (action === 'reset') {
    await db.prepare('DELETE FROM artwork_positions WHERE art = ? AND layout = ?').bind(art, layout).run()
  } else if (action === 'save' && validInt(x,-700,1700) && validInt(y,-700,1700)
    && validInt(zoom,100,250) && Number.isFinite(rotation) && rotation >= -180 && rotation <= 180) {
    await db.prepare(
      'INSERT INTO artwork_positions (art,layout,x,y,zoom,rotation) VALUES (?,?,?,?,?,?) ON CONFLICT(art,layout) DO UPDATE SET x=excluded.x, y=excluded.y, zoom=excluded.zoom, rotation=excluded.rotation'
    ).bind(art, layout, x, y, zoom, rotation).run()
  } else return reply({ error: '取景参数超出范围。' }, 400)
  return read()
}
