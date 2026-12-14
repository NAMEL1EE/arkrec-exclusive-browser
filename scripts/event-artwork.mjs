import { readFile, writeFile, rename, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const publisher = '7779816949641'
const store = 'https://apps.apple.com/cn/app/id1454663939'
const day = seconds => Math.floor((seconds + 8 * 3600) / 86400)
const norm = name => name.normalize('NFKC').replace(/[\s-]+/g,'').toLowerCase()
const base = new URL('../',import.meta.url)
const dataFile = (root,file) => new URL(file,root)
async function load(root,file,key) {
  const raw = await readFile(dataFile(root,file),'utf8')
  const prefix = key ? 'window.ARKREC_' + key + ' = ' : ''
  if (!raw.startsWith(prefix)) throw new Error('文件格式不正确 ' + file)
  return JSON.parse(raw.slice(prefix.length).trimEnd().replace(/;$/, ''))
}
async function save(file,text) {
  const tmp = new URL(file.href+'.tmp')
  await writeFile(tmp,text)
  await rename(tmp,file)
}

// Match the bot's official account and campaign rule. A calendar prediction,
// a rerun, an operator PV or a recruitment post cannot establish a PV date.
export function findPV(rows,event,now) {
  const name = norm(event.name)
  return rows.filter(r => r?.user?.id != null && String(r.user.id) === publisher && typeof r.item?.title === 'string')
    .map(({item}) => ({title:norm(item.title), time:Number(item.publishedAtTs || item.publishAtTs || item.timestamp)}))
    .filter(({title,time}) => Number.isSafeInteger(time) && time >= event.announcedAt - 86400 && time <= now
      && title.includes('活动宣传pv') && !/复刻|技能|干员前瞻/.test(title)
      && [...title.matchAll(/[「『【《]([^」』】》]+)[」』】》]/gu)].some(m => m[1] === name))
    .sort((a,b) => a.time-b.time)[0]?.time
}

export function images(html) {
  const raw = html.match(/<script\b[^>]*\bid=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i)?.[1]
  if (!raw) throw new Error('App Store 活动页格式变化')
  const shelves = JSON.parse(raw)?.data
  if (!Array.isArray(shelves)) throw new Error('App Store 缺少活动列表')
  return shelves.flatMap(s => s?.data?.shelfMapping?.appEvents?.items ?? [])
}
export function pickImage(items,event) {
  const matches = new Map()
  for (const a of items) {
    const img = a?.moduleArtwork
    if (a?.$kind !== 'AppEvent' || !/^\d{5,18}$/.test(a.appEventId) || typeof a.title !== 'string'
        || !img || img.width !== 3840 || img.height !== 2160 || img.crop !== 'sr') continue
    const title = norm(a.title)
    if (/复刻|寻访|时装|服饰|新装|礼包|签到|家具|招募/.test(title)) continue
    const names = [...title.matchAll(/[「『【《]([^」』】》]+)[」』】》]/gu)]
    if (!names.some(m => m[1] === norm(event.name))) continue
    const start = Date.parse(a.startDate)/1000
    if (!Number.isFinite(start) || Math.abs(day(start)-day(event.start)) > 1) continue
    if (!/^https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/[a-z0-9_./~-]+\/\{w\}x\{h\}\{c\}\.\{f\}$/i.test(img.template)) continue
    const url = img.template.replace('{w}x{h}{c}.{f}','3840x2160sr.jpg')
    matches.set(url,{id:'apple-'+a.appEventId,url})
  }
  return matches.size === 1 ? [...matches.values()][0] : null
}

export function is4k(bytes) {
  if (bytes.length < 10000 || bytes.length > 16*1024*1024 || bytes.readUInt16BE(0) !== 0xffd8
      || bytes.readUInt16BE(bytes.length-2) !== 0xffd9) return false
  for (let i=2; i+9 < bytes.length && bytes[i] === 255;) {
    const marker = bytes[i+1], size = bytes.readUInt16BE(i+2)
    if (size < 2 || i+size+2 > bytes.length || marker === 0xda) return false
    if ([0xc0,0xc1,0xc2].includes(marker)) return size >= 8 && bytes.readUInt16BE(i+5) === 2160 && bytes.readUInt16BE(i+7) === 3840
    i += 2 + size
  }
  return false
}

async function get(url) {
  const response = await fetch(url,{signal:AbortSignal.timeout(20000),redirect:url===store?'follow':'error'})
  if (!response.ok || Number(response.headers.get('content-length')) > 16*1024*1024) throw new Error('图片来源响应异常 '+response.status)
  return Buffer.from(await response.arrayBuffer())
}

// Fetch list metadata only. Chrome is already present on GitHub's Ubuntu runner.
export async function officialFeed(pending,now,driver) {
  if (!driver) {
    const require = createRequire(import.meta.url)
    if (process.env.GITHUB_ACTIONS === 'true') {
      const folder = await mkdtemp(join(process.env.RUNNER_TEMP,'arkrec-pv-'))
      execFileSync('npm',['install','--prefix',folder,'--no-save','--ignore-scripts','--no-fund','--no-audit','playwright-core@1.56.1'],{timeout:60000})
      driver = require(join(folder,'node_modules/playwright-core'))
    } else driver = require('playwright-core')
  }
  const browser = await driver.chromium.launch({channel:process.platform==='win32'?'msedge':'chrome'})
  try {
    const page = await browser.newPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',acceptDownloads:false})
    await page.route('**/*',route=>{
      const r = route.request()
      if (['image','media','font','stylesheet'].includes(r.resourceType()) || /\/comment\/|\/web\/v\d+\/item$/.test(new URL(r.url()).pathname)) return route.abort()
      return route.continue()
    })
    const rows = []
    for (let i=0;i<3;i++) {
      const next = page.waitForResponse(async r => {
        const u = new URL(r.url())
        return u.origin === 'https://zonai.skland.com' && u.pathname === '/web/v2/home/index'
          && r.ok() && (await r.json().catch(()=>null))?.code === 0
      },{timeout:i?4500:20000}).catch(()=>null)
      if (!i) await page.goto('https://www.skland.com/game/arknights?cateId=1',{waitUntil:'domcontentloaded',timeout:25000})
      else await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight))
      const response = await next
      if (!response) break
      const {data} = await response.json()
      if (!Array.isArray(data?.list) || !data.list.length) break
      rows.push(...data.list)
      if (data.hasMore === false || pending.every(e=>findPV(rows,e,now))) break
    }
    if (!rows.length) throw new Error('未能读取森空岛官方动态')
    return rows
  } finally { await browser.close() }
}

export async function sync({root=base, now=Math.floor(Date.now()/1000), feed=officialFeed, fetchFile=get}={}) {
  const today = day(now)
  const [schedule,library,state] = await Promise.all([
    load(root,'dist/event-schedule.js','EVENT_SCHEDULE'),
    load(root,'dist/kv-library.js','KV_LIBRARY'),
    load(root,'data/kv-watch.json')
  ])
  const known = new Set(library.map(a=>norm(a.name)))
  const events = schedule.filter(e=>e.noticeId && Number.isSafeInteger(e.announcedAt)
    && e.announcedAt <= now && !e.rerun && !e.name.includes('复刻') && !known.has(norm(e.name))
    && e.end>=now && day(e.start)-11<=today && today<=day(e.start)+1)
  if (!events.length || state.checked === today) return '今日没有待检查的新活动'
  const pv = {}
  for (const e of events) {
    const stamp = state.pv?.[e.noticeId]
    if (Number.isSafeInteger(stamp) && stamp>=e.announcedAt-86400 && stamp<=now) pv[e.noticeId]=stamp
  }
  const pending = events.filter(e=>!pv[e.noticeId])
  if (pending.length) {
    try {
      const rows = await feed(pending,now)
      for (const e of pending) {
        const time = findPV(rows,e,now)
        if (time) pv[e.noticeId]=time
      }
    } catch (error) { console.warn('活动 PV 确认失败，保留旧图。',error.message) }
  }
  await save(dataFile(root,'data/kv-watch.json'), JSON.stringify({checked:today,pv},null,2)+'\n')
  // One shared request each evening from max(PV+1, launch-2) through launch+1.
  const due = events.filter(e=>pv[e.noticeId] && day(pv[e.noticeId]) < today && today>=day(e.start)-2)
  if (!due.length) return '未到取图时间，跳过 App Store'
  const items = images((await fetchFile(store)).toString('utf8'))
  const additions = []
  const snapshot = await load(root,'dist/snapshot.js','SNAPSHOT')
  for (const e of due) {
    const candidate = pickImage(items,e)
    if (!candidate || known.has(norm(e.name)) || library.some(a=>a.id===candidate.id)) continue
    try {
      const {id,url} = candidate
      const bytes = await fetchFile(url)
      if (!is4k(bytes)) throw new Error('未取得完整的 3840 × 2160 JPEG')
      const file = 'kv-'+id+'.jpg'
      await writeFile(dataFile(root,'dist/'+file),bytes,{flag:'wx'})
      const group = snapshot.groups.find(g=>g.story==='活动关卡' && norm(g.episode)===norm(e.name))
      const code = group?.eventCode || group?.stages?.[0]?.operation?.match(/^([A-Z]{2})-/)?.[1] || ''
      library.push({id,name:e.name,code,src:'./'+file,start:e.start,end:e.end})
      known.add(norm(e.name))
      additions.push(e.name)
    } catch (error) { console.warn('未添加活动图',e.name,error.message) }
  }
  if (!additions.length) return '当日尚无匹配的 4K 图'
  await save(dataFile(root,'dist/kv-library.js'),'window.ARKREC_KV_LIBRARY = '+JSON.stringify(library,null,2)+'\n')
  return '已新增 4K 活动图 '+additions.join('、')
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) console.log(await sync())
