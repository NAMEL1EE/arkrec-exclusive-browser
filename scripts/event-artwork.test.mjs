import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { findPV, is4k, pickImage, sync } from './event-artwork.mjs'

const stamp = date => Date.parse('2026-'+date+'+08:00') / 1000
const event = {name:'星星不愿入睡', noticeId:'4913', announcedAt:stamp('11-27T11:00'),
  start:stamp('12-02T12:00'),end:stamp('12-16T03:59'),rerun:false}
const post = (title, time=event.announcedAt+31, id='7779816949641') => ({
  user:{id},item:{title,publishedAtTs:time}
})
const title = '《明日方舟》SideStory「星星不愿入睡」活动宣传PV'
const promo = {$kind:'AppEvent',appEventId:'6835875981',title:'SideStory「星星不愿入睡」开启',
  startDate:'2026-12-02T04:00:00.000Z',moduleArtwork:{width:3840,height:2160,crop:'sr',
    template:'https://is1-ssl.mzstatic.com/image/thumb/qs_CFcSZ81iQeJnmV4fMPA/{w}x{h}{c}.{f}'}}
const applePage = items => Buffer.from('<script id="serialized-server-data">'+
  JSON.stringify({data:[{data:{shelfMapping:{appEvents:{items}}}}]})+'</script>')

test('只接受同名官方活动宣传 PV',()=>{
  assert.equal(findPV([post(title)],event,event.start),event.announcedAt+31)
  assert.equal(findPV([post(title,event.start,'123'),post(title,event.start+10),
    post(title,event.announcedAt-90000),post(title.replace('活动宣传','技能展示')),
    post(title.replace('睡','睡去')),post(title.replace('活动','复刻活动'))],event,event.start),undefined)
})
test('拒绝同名寻访、低分辨率、错误域名和歧义图片',()=>{
  const change = fields=>({...promo,moduleArtwork:{...promo.moduleArtwork,...fields}})
  assert.equal(pickImage([{...promo,title:'「星星不愿入睡」寻访限时开启'},change({width:1920}),
    change({template:promo.moduleArtwork.template.replace('mzstatic.com','example.org')})],event),null)
  assert.equal(pickImage([promo,change({template:promo.moduleArtwork.template.replace('qs_','ab_')})],event),null)
  assert(!is4k(Buffer.from('invalid')))
})
test('同日去重，复刻与已有底图不查，首张合格原图入库即停',async()=>{
  await using dir=await mkdtempDisposable(join(tmpdir(),'arkrec-pv-'))
  const root=pathToFileURL(dir.path+'/')
  const put=(name,body)=>writeFile(new URL(name,root),body)
  await Promise.all(['dist','data'].map(d=>mkdir(new URL(d,root))))
  await Promise.all([put('data/kv-watch.json','{}'),put('dist/kv-library.js','window.ARKREC_KV_LIBRARY = []'),
    put('dist/snapshot.js','window.ARKREC_SNAPSHOT = {"groups":[]};\n')])
  const setEvent=e=>put('dist/event-schedule.js','window.ARKREC_EVENT_SCHEDULE = '+JSON.stringify([e]))
  let feeds=0,checks=0,downloads=0
  const run=(date,rows=[post(title)])=>sync({root,now:stamp(date+'T20:17'),feed:async()=>{feeds++;return rows},
    fetchFile:async url=>{
      if(url.startsWith('https://apps.apple.com/')) return applePage(++checks===3?[promo]:[])
      downloads++
      return readFile(new URL('../dist/kv-ds-4k.jpg',import.meta.url))
    }})
  await setEvent({...event,rerun:true})
  await run('12-02')
  assert.equal(feeds,0)
  await setEvent(event)
  for(const d of ['11-27','11-28','11-29','11-30','11-30','12-01','12-02','12-03','12-04']) await run(d)
  assert.deepEqual([feeds,checks,downloads],[1,3,1])
  assert.match(await readFile(new URL('dist/kv-library.js',root),'utf8'),/kv-apple-6835875981.jpg/)
  await put('dist/kv-library.js','window.ARKREC_KV_LIBRARY = []')
  await put('data/kv-watch.json','{}')
  await run('12-01',[])
  await run('12-02',[post(title,stamp('12-02T10:00'))])
  await run('12-04')
  assert.deepEqual([feeds,checks,downloads],[3,3,1])
})
