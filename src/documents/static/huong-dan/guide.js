// Hướng dẫn sử dụng Thư viện số: tìm kiếm, mục lục, phóng to ảnh.
;(function () {
  const normalize = (text) =>
    (text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')

  const sections = Array.from(document.querySelectorAll('main section[id]'))
  const tocLinks = Array.from(document.querySelectorAll('nav.toc a[href^="#"]'))

  // ---- search: hide sections that do not contain every word ----
  const search = document.getElementById('search')
  const noResults = document.getElementById('no-results')
  const index = sections.map((s) => normalize(s.textContent))
  search?.addEventListener('input', () => {
    const words = normalize(search.value).split(/\s+/).filter(Boolean)
    let shown = 0
    sections.forEach((section, i) => {
      const match = words.every((w) => index[i].includes(w))
      section.classList.toggle('hidden', !match)
      if (match) shown++
    })
    tocLinks.forEach((link) => {
      const target = document.getElementById(link.hash.slice(1))
      const section = target?.closest('section[id]')
      link.parentElement.style.display =
        section && section.classList.contains('hidden') ? 'none' : ''
    })
    noResults.style.display = shown ? 'none' : 'block'
  })

  // ---- highlight the current section in the table of contents ----
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return
        tocLinks.forEach((l) =>
          l.classList.toggle('active', l.hash === `#${entry.target.id}`)
        )
      })
    },
    { rootMargin: '-70px 0px -70% 0px' }
  )
  sections.forEach((s) => observer.observe(s))

  // ---- mobile menu ----
  document.getElementById('menu-toggle')?.addEventListener('click', () => {
    document.body.classList.toggle('menu-open')
  })
  tocLinks.forEach((l) =>
    l.addEventListener('click', () => document.body.classList.remove('menu-open'))
  )

  // ---- lightbox ----
  const lightbox = document.getElementById('lightbox')
  const big = lightbox.querySelector('img')
  document.querySelectorAll('figure img').forEach((img) => {
    img.addEventListener('click', () => {
      big.src = img.src
      big.alt = img.alt
      lightbox.classList.add('open')
    })
  })
  lightbox.addEventListener('click', () => lightbox.classList.remove('open'))
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') lightbox.classList.remove('open')
  })

  // ---- back to top ----
  const toTop = document.getElementById('to-top')
  window.addEventListener('scroll', () => {
    toTop.style.display = window.scrollY > 600 ? 'block' : 'none'
  })

  // a deep link (#cau-hinh-...) must land on its section even while a
  // search hides other sections
  const reveal = () => {
    const target = location.hash && document.getElementById(location.hash.slice(1))
    if (!target) return
    if (target.closest('section.hidden') && search) {
      search.value = ''
      search.dispatchEvent(new Event('input'))
    }
    target.scrollIntoView({ behavior: 'instant' })
  }
  window.addEventListener('hashchange', reveal)
  reveal()
})()
