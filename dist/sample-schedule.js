// Only sample.html loads this fixture. Use the real catalog, with simulated schedules.
(() => {
  const count = new URLSearchParams(location.search).get('events')
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const base = today.getTime() / 1000
  const day = 86400
  const open = { name: '星星不愿入睡', start: base - 6 * day, end: base + 3 * day + 14399 }
  const second = { name: '时间啊，向前！', start: base - 2 * day, end: base + 6 * day + 14399 }
  const rerun = { name: '未许之地', start: base + 3 * day + 14400, end: base + 14 * day, rerun: true, noticeId: '4912' }
  if (count === '3-next') {
    second.start = base + day + 43200
    second.noticeId = 'sample'
  }
  if (count === '3-open') rerun.start = base - day
  window.ARKREC_EVENT_SCHEDULE = count === '1' ? [open] : [open, second, rerun]
})()
