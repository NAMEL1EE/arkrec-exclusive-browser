(() => {
  const button = document.getElementById('back-to-top')
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')

  function updateVisibility() {
    button.hidden = window.scrollY < Math.min(220, window.innerHeight / 3)
  }

  button.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'instant' : 'smooth' })
    const heading = document.querySelector('.brand')
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  })
  window.addEventListener('scroll', updateVisibility, { passive: true })
  window.addEventListener('resize', updateVisibility)
  window.addEventListener('pageshow', updateVisibility)
  updateVisibility()
})()
