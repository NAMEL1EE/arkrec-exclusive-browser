(() => {
  // referenceHeight only calibrates old zoom and position values. The full image is available.
  const catalog = [
    { id:'ds', name:'星星不愿入睡', code:'DS', src:'./kv-ds-4k.jpg', referenceHeight:.715, focus:[.369,.534], zoom:148, target:.637 },
    { id:'tl', name:'时间啊，向前！', code:'TL', src:'./kv-tl-4k.jpg', referenceHeight:.68, focus:[.452,.335], zoom:134, target:.677 },
    { id:'ur-4k', name:'未许之地', code:'UR', src:'./ur-kv-4k.jpg', focus:[.468,.325], zoom:176, tallZoom:178, target:.642 }
  ]
  const base = window.ARKREC_SITE_CONFIG
  const local = ['127.0.0.1','localhost'].includes(location.hostname) && location.protocol === 'http:'
  const endpoint = base?.artworkUrl || (base?.apiUrl ? new URL('/api/artwork',base.apiUrl).href : local ? '/api/artwork' : null)
  const saved = new Map()
  function remember(rows) {
    saved.clear()
    for (const {art,layout,x,y,zoom,rotation=0} of rows) saved.set(art + '/' + layout, {x,y,zoom,rotation})
  }
  const tones = new Map()
  function sampleArtwork(image) {
    const canvas = document.createElement('canvas')
    canvas.width = 72
    canvas.height = 24
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const colors = new Map()
    // Combine similar pixels so tiny changes in a JPEG don't split a large color field.
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b, alpha] = pixels.subarray(i, i + 4)
      if (alpha < 180 || Math.max(r, g, b) - Math.min(r, g, b) < 16) continue
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
      const color = colors.get(key) ?? { count: 0, r: 0, g: 0, b: 0 }
      color.count++
      color.r += r
      color.g += g
      color.b += b
      colors.set(key, color)
    }
    const dominant = [...colors.values()].sort((a, b) => b.count - a.count)[0]
    if (!dominant) return null
    const rgb = [dominant.r, dominant.g, dominant.b].map(sum => sum / dominant.count)
    const mean = (rgb[0] + rgb[1] + rgb[2]) / 3
    // Darken the sampled color against a cool base for the white title.
    const base = [1, 2, 22]
    return rgb.map((value, i) => {
      const shaded = value * .4 + (value - mean) * .76 + base[i]
      return Math.round(Math.max(16, Math.min(111, shaded)))
    }).join(' ')
  }

  const clamp = n => Math.min(1000, Math.max(0, Math.round(n)))
  const mobile = matchMedia('(max-width:760px)')
  function layoutFor(card) {
    const count = Number(card.closest('.activity-windows').dataset.count)
    if (!mobile.matches) return count === 1 ? 'wide' : count === 2 ? 'pair' : 'triple'
    return card.clientWidth > card.closest('.activity-windows').clientWidth * .6 ? 'mobile' : 'compact'
  }


  // Keep 0..1000 identical for existing layouts. The last 700 units now
  // traverse the rest of the source plus the same off-canvas margin.
  function axis(distance, span, extra = 0) {
    const min = -.7 * span, max = distance + extra + .7 * span
    const tail = max - distance
    return {
      min, max,
      offset(n) {
        if (n < 0) return n * span / 1000
        if (n > 1000) return distance + (n - 1000) * tail / 700
        return n * distance / 1000
      },
      encode(px) {
        const n = px < 0 ? px * 1000 / span : px > distance ? 1000 + (px-distance)*700/tail
          : distance ? px * 1000 / distance : 500
        return Math.max(-700, Math.min(1700, Math.round(n)))
      }
    }
  }

  // Blend only the outer edges of the original when they enter the card.
  function blendEdges(img, width, height, left, top, w, h, rotation) {
    const rad = rotation * Math.PI / 180
    const c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad))
    const overX = (w*c + h*s - w)/2, overY = (h*c + w*s - h)/2
    const layers = []
    function fade(side, exposed, limit) {
      if (exposed <= .01) return
      const size = Math.min(limit, exposed * 1.4)
      layers.push('linear-gradient(to '+side+',transparent,black '+size+'px)')
    }
    fade('right',left+overX,Math.min(w*.17,width*.22))
    fade('left',w+overX-left-width,w*.12)
    fade('bottom',top+overY,h*.17)
    fade('top',h+overY-top-height,h*.17)
    img.style.maskImage = layers.join(',') || 'none'
  }

  function frame(card, art, options = {}) {
    const img = card.querySelector('.event-art')
    if (!img?.naturalWidth || !card.clientWidth || !card.clientHeight) return
    const w = card.clientWidth, h = card.clientHeight
    const ratio = img.naturalWidth / img.naturalHeight
    const reference = art.referenceHeight ?? 1
    const minWidth = Math.max(.8 * w, h * ratio / reference)
    const zoom = options.zoom ?? Math.max(art.tallZoom ?? 112, Math.round(art.zoom * .8 * w / minWidth))
    const rotation = options.rotation ?? 0
    const width = minWidth * zoom / 100
    const height = width / ratio
    const pad = w * .24
    const dx = width - w + pad
    const dy = Math.max(0, height * reference - h)
    const axes = {x:axis(dx,w), y:axis(dy,h,Math.max(0,height-h-dy))}
    const x = options.x ?? clamp(1000 * (pad + width * art.focus[0] - w * art.target) / dx)
    const y = options.y ?? (dy < .01 ? 500 : clamp(1000 * (art.focus[1] * height - h * .46) / dy))
    const left = pad - axes.x.offset(x)
    const top = -axes.y.offset(y)
    Object.assign(img.style, {
      width:width + 'px', height:height + 'px', left:left + 'px', top:top + 'px',
      transformOrigin:(w/2-left)+'px '+(h/2-top)+'px', transform:'rotate('+rotation+'deg)'
    })
    blendEdges(img,width,height,left,top,w,h,rotation)
    return {x,y,zoom,rotation,axes,pad,left,top,width,height,w,h}
  }
  function attach(card, episode, onReady) {
    const art = catalog.find(a => a.name === episode)
    if (!art) return
    const img = new Image()
    img.className = 'event-art'
    img.alt = ''
    img.draggable = false
    img.onload = () => {
      if (img.parentElement !== card) return
      if (!tones.has(art.id)) tones.set(art.id, sampleArtwork(img))
      const tone = tones.get(art.id)
      if (tone) card.style.setProperty('--tone',tone)
      if (onReady) onReady()
      else {
        const paint = () => frame(card, art, saved.get(art.id + '/' + layoutFor(card)))
        paint()
        observer.observe(card)
      }
      img.style.visibility = 'visible'
    }
    img.onerror = () => img.remove()
    img.src = art.src
    card.prepend(img)
    // The editor reuses one card when switching artwork.
    if (!card.querySelector('.art-blur')) {
      const blur = document.createElement('span')
      blur.className = 'art-blur'
      blur.setAttribute('aria-hidden','true')
      for (let i = 0; i < 4; i++) blur.append(document.createElement('span'))
      card.append(blur)
    }
  }
  const observer = new ResizeObserver(entries => {
    for (const {target} of entries) paintCard(target)
  })
  function paintCard(card) {
    if (!card.isConnected) return observer.unobserve(card)
    const art = catalog.find(a => a.name === card.dataset.episode)
    if (art) frame(card, art, saved.get(art.id + '/' + layoutFor(card)))
  }
  async function load() {
    if (!endpoint) return
    try {
      const response = await fetch(endpoint, {cache:'no-store'})
      if (!response.ok) return
      remember((await response.json()).positions)
      document.querySelectorAll('.activity-windows .active-activity-link').forEach(paintCard)
    } catch { /* The local defaults remain usable offline. */ }
  }
  window.ArkArtwork = {catalog, endpoint, attach, frame, saved, remember, load}
})()
