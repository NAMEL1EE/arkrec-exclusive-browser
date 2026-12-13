(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const kv = window.ArkArtwork
  const layouts = {
    wide:['电脑单卡',1184,156], pair:['电脑双卡',584,134], triple:['电脑三卡',384,128],
    mobile:['手机整行',366,105], compact:['手机并排',178,118]
  }
  const card = $('example')
  let key = '', art, current, drag, dirty = false, restoring = false, busy = false
  let mode = matchMedia('(max-width:760px)').matches ? 'compact' : 'triple'
  function message(text, error = false) {
    $('status').textContent = text
    $('status').dataset.error = error
  }
  async function request(data) {
    if (!kv.endpoint) throw new Error('管理服务未配置。')
    const res = await fetch(kv.endpoint, {
      method:'POST', cache:'no-store', redirect:'error',
      headers:{'Content-Type':'application/json', Authorization:'Bearer '+key},
      body:JSON.stringify(data), signal:AbortSignal.timeout(12000)
    })
    const body = await res.json()
    if (!res.ok || !Array.isArray(body.positions)) throw new Error(body.error || '管理服务暂时不可用。')
    kv.remember(body.positions)
  }
  const selection = () => art.id + '/' + mode
  const canLeave = () => !busy && (!dirty || confirm('当前布局还未保存，放弃这次调整吗？'))
  function setDirty(flag, reset = false) {
    dirty = flag
    restoring = reset
    $('undo').disabled = $('save').disabled = !flag
    message(reset ? '保存后恢复默认取景' : flag ? '尚未保存' : '')
  }
  function fit() {
    const [,w,h] = layouts[mode]
    const stage = $('stage')
    const available = stage.clientWidth - parseFloat(getComputedStyle(stage).paddingLeft) * 2
    const scale = Math.min(1, available / w)
    $('canvas').style.width = w * scale + 'px'
    $('canvas').style.height = h * scale + 'px'
    card.style.transform = 'scale(' + scale + ')'
  }
  new ResizeObserver(fit).observe($('stage'))
  function paint(options) {
    const value = kv.frame(card, art, options)
    if (!value) return
    current = value
    for (const n of ['x','y']) {
      const dist = n === 'x' ? value.dx : value.dy
      const span = n === 'x' ? value.w : value.h
      const pos = (dist + .7*span - kv.travel(value[n],dist,span)) / (dist + 1.4*span)
      $(n).value = Math.round(pos * 1000)
      $(n+'-value').textContent = Math.round(pos*1000)/10 + '%'
    }
    $('zoom').value = value.zoom
    $('zoom-value').textContent = value.zoom + '%'
    $('rotation').value = value.rotation
    $('rotation-value').textContent = value.rotation + '°'
    $('level').disabled = !value.rotation
  }
  function choose(next) {
    mode = next
    const [,w,h] = layouts[mode]
    card.style.width = w + 'px'
    card.style.height = h + 'px'
    $('size').textContent = w + ' × ' + h + ' px'
    for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.layout === mode)
    fit()
    paint(kv.saved.get(selection()))
    setDirty(false)
  }
  function selectArt(value) {
    art = value
    current = null
    $('activity').value = art.id
    $('adjust').disabled = true
    card.querySelector('img')?.remove()
    card.style.removeProperty('--tone')
    const future = art.code === 'UR'
    $('canvas').classList.toggle('upcoming-activities',future)
    $('state').textContent = future ? '即将开放' : '正在开放'
    $('date').textContent = future ? '12/16 04:00' : art.id === 'tl' ? '12/19 03:59' : '12/16 03:59'
    $('verb').textContent = future ? ' 开放' : ' 结束'
    $('code').textContent = art.code
    $('name').textContent = art.name + (future ? '·复刻' : '')
    card.dataset.episode = art.name
    choose(mode)
    kv.attach(card,art.name,()=>{
      if (art !== value) return
      choose(mode)
      $('adjust').disabled = false
    })
    card.querySelector('img').addEventListener('error',()=>message('原图加载失败，请重新选择活动。',true))
  }
  for (const a of kv.catalog) $('activity').add(new Option(a.code + '　' + a.name, a.id))
  $('activity').onchange = () => {
    if (!canLeave()) { $('activity').value = art.id; return }
    selectArt(kv.catalog.find(a=>a.id === $('activity').value))
  }
  for (const [layout,[label]] of Object.entries(layouts)) {
    const button = document.createElement('button')
    button.dataset.layout = layout
    button.textContent = label
    button.onclick = () => { if (layout !== mode && canLeave()) choose(layout) }
    $('modes').append(button)
  }


  function move(start, dx, dy) {
    // Convert a screen-space drag to the rotated image's local axes.
    const angle = start.rotation * Math.PI / 180
    const c = Math.cos(angle), s = Math.sin(angle)
    const x = kv.encode(kv.travel(start.x,start.dx,start.w) - dx*c - dy*s, start.dx, start.w)
    const y = kv.encode(kv.travel(start.y,start.dy,start.h) + dx*s - dy*c, start.dy, start.h)
    if (x === current.x && y === current.y) return
    paint({...start,x,y})
    setDirty(true)
  }
  function zoom(z) {
    const next = Math.max(100,Math.min(250,z))
    if (next === current.zoom) return
    const factor = next/current.zoom
    const left = current.left*factor + current.w*(1-factor)/2
    const top = current.top*factor + current.h*(1-factor)/2
    const {dx,dy,pad,height} = kv.frame(card,art,{zoom:next})
    paint({zoom:next,rotation:current.rotation,
      x:kv.encode(pad-left,dx,current.w), y:kv.encode(-top-height*art.top,dy,current.h)})
    setDirty(true)
  }
  function rotate(rotation) {
    if (rotation === current.rotation) return
    paint({...current,rotation})
    setDirty(true)
  }
  $('rotation').oninput = () => rotate(Number($('rotation').value))
  $('level').onclick = () => rotate(0)
  card.onpointerdown = e => {
    if (busy || !current || !e.isPrimary || e.button !== 0) return
    card.setPointerCapture(e.pointerId)
    drag = {x:e.clientX,y:e.clientY,start:current,id:e.pointerId}
  }
  card.onpointermove = e => {
    if (!drag || e.pointerId !== drag.id || busy) return
    const scale = card.clientWidth / card.getBoundingClientRect().width
    move(drag.start,(e.clientX-drag.x)*scale,(e.clientY-drag.y)*scale)
  }
  card.onlostpointercapture = () => { drag = null }
  card.addEventListener('wheel', e => {
    if (!current || busy || e.ctrlKey || !e.deltaY) return
    e.preventDefault()
    zoom(current.zoom - Math.sign(e.deltaY)*3)
  },{passive:false})
  card.onkeydown = e => {
    const delta = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]}[e.key]
    if (!delta || !current || busy) return
    e.preventDefault()
    move(current,...delta.map(n=>n*(e.shiftKey?10:1)))
  }
  for (const n of ['x','y']) $(n).oninput = () => {
    const dist = n === 'x' ? current.dx : current.dy
    const span = n === 'x' ? current.w : current.h
    const offset = dist + .7*span - Number($(n).value)/1000 * (dist + 1.4*span)
    paint({...current,[n]:kv.encode(offset,dist,span)})
    setDirty(true)
  }
  $('zoom').oninput = () => zoom(Number($('zoom').value))
  $('reset').onclick = () => { paint(); setDirty(true,true) }
  $('undo').onclick = () => choose(mode)
  $('save').onclick = async () => {
    if (busy || !dirty) return
    busy = $('adjust').disabled = true
    message('正在保存…')
    const {x,y,zoom,rotation} = current
    try {
      await request({action:restoring?'reset':'save', art:art.id, layout:mode,x,y,zoom,rotation})
      choose(mode)
      message('已保存 · ' + layouts[mode][0])
    } catch (e) {
      message('保存失败。' + e.message,true)
    } finally { busy = $('adjust').disabled = false }
  }
  $('pick').onclick = () => $('file').click()
  $('file').onchange = async () => {
    const file = $('file').files[0]
    $('file').value = ''
    if (!file) return
    if (file.size > 128) { $('login-error').textContent='请选择管理密钥文件。'; return }
    $('key').value = (await file.text()).trim()
    $('login').requestSubmit()
  }
  $('login').onsubmit = async e => {
    e.preventDefault()
    if (busy) return
    const input = $('key').value.trim()
    $('key').value = ''
    if (!/^[a-f0-9]{64}$/.test(input)) { $('login-error').textContent='管理密钥格式不正确。'; return }
    key = input
    busy = true
    $('login-error').textContent = '正在验证…'
    try {
      await request({action:'login'})
      $('login-error').textContent = ''
      $('login').hidden = true
      $('editor').hidden = $('logout').hidden = false
      selectArt(kv.catalog[0])
    } catch (err) {
      key = ''
      $('login-error').textContent = '无法进入管理。' + err.message
    } finally { busy = false }
  }
  $('logout').onclick = () => {
    if (!canLeave()) return
    key = ''
    dirty = false
    location.reload()
  }
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}})
  window.addEventListener('pagehide',()=>{ key = '' })
  window.addEventListener('pageshow', e=>{ if(e.persisted) location.reload() })
})()
