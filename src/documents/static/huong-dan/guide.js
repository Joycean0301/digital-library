// Hướng dẫn sử dụng Thư viện số: liên kết sâu, tìm kiếm, menu, phóng to ảnh.
;(function () {
  const root = document.body.dataset.root || '/huong-dan/'

  // ---- old deep links (huong-dan/#anchor) go to the page holding the anchor ----
  let anchors = {}
  try {
    anchors = JSON.parse(document.getElementById('guide-anchors').textContent)
  } catch (e) {}
  const jumpToAnchor = () => {
    const id = decodeURIComponent(location.hash.slice(1))
    if (!id || document.getElementById(id)) return false
    const page = anchors[id]
    if (page && page !== location.pathname) {
      location.replace(`${page}#${encodeURIComponent(id)}`)
      return true
    }
    return false
  }
  if (jumpToAnchor()) return
  window.addEventListener('hashchange', jumpToAnchor)
  // land on the anchor reliably (smooth scrolling can skip the initial jump)
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)))
  if (target) target.scrollIntoView({ behavior: 'instant' })

  const normalize = (text) =>
    (text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')

  // ---- search across every page the reader may open ----
  const search = document.getElementById('search')
  const results = document.getElementById('search-results')
  const navItems = Array.from(document.querySelectorAll('nav.sidebar li[data-slug]'))
  let index = null
  let selected = -1

  const loadIndex = () => {
    if (index) return Promise.resolve(index)
    return fetch(`${root}tim-kiem.json`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
      .then((entries) => {
        index = entries.map((e) => ({
          ...e,
          haystack: normalize(`${e.title} ${e.text}`),
          plain: normalize(e.text),
        }))
        return index
      })
  }

  const escapeHtml = (s) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

  // a short excerpt around the first word found (the text and its normalized
  // form have the same length for Vietnamese, so offsets line up)
  const excerpt = (entry, words) => {
    const pos = Math.max(0, entry.plain.indexOf(words[0]))
    const start = Math.max(0, pos - 50)
    let text = entry.text.slice(start, start + 150)
    if (start > 0) text = `…${text}`
    if (start + 150 < entry.text.length) text += '…'
    let out = escapeHtml(text)
    const norm = normalize(out)
    const marks = []
    words.forEach((w) => {
      let i = norm.indexOf(w)
      if (i >= 0) marks.push([i, i + w.length])
    })
    marks.sort((a, b) => b[0] - a[0])
    marks.forEach(([a, b]) => {
      out = `${out.slice(0, a)}<mark>${out.slice(a, b)}</mark>${out.slice(b)}`
    })
    return out
  }

  const showResults = (matches, words) => {
    selected = -1
    if (!words.length) {
      results.hidden = true
      return
    }
    results.innerHTML = matches.length
      ? matches
          .slice(0, 12)
          .map(
            (e) =>
              `<li><a href="${e.url}"><span class="result-group">${escapeHtml(e.group)}</span>` +
              `<span class="result-title">${escapeHtml(e.title)}</span>` +
              `<span class="result-text">${excerpt(e, words)}</span></a></li>`
          )
          .join('')
      : '<li class="empty">Không tìm thấy mục nào phù hợp. Hãy thử từ khóa khác.</li>'
    results.hidden = false
  }

  const runSearch = () => {
    const words = normalize(search.value).split(/\s+/).filter(Boolean)
    loadIndex().then((entries) => {
      const matches = words.length
        ? entries.filter((e) => words.every((w) => e.haystack.includes(w)))
        : entries
      const slugs = new Set(matches.map((e) => e.slug))
      navItems.forEach((li) =>
        li.classList.toggle('filtered-out', words.length > 0 && !slugs.has(li.dataset.slug))
      )
      showResults(matches, words)
    })
  }

  if (search) {
    search.addEventListener('focus', loadIndex, { once: true })
    search.addEventListener('input', runSearch)
    search.addEventListener('keydown', (e) => {
      const links = Array.from(results.querySelectorAll('a'))
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (!links.length) return
        selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length
        links.forEach((l, i) => l.classList.toggle('selected', i === selected))
      } else if (e.key === 'Enter' && links.length) {
        e.preventDefault()
        location.href = links[Math.max(selected, 0)].href
      } else if (e.key === 'Escape') {
        search.value = ''
        runSearch()
        search.blur()
      }
    })
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search')) results.hidden = true
    })
    search.addEventListener('focus', () => {
      if (search.value.trim()) results.hidden = false
    })
  }

  // ---- mobile menu ----
  document.getElementById('menu-toggle')?.addEventListener('click', () => {
    document.body.classList.toggle('menu-open')
  })
  document.querySelectorAll('nav.sidebar a').forEach((l) =>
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
})()
