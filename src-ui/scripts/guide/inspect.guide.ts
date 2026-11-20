import { test } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Dev helper: dump rendered HTML of pages (not part of the guide output).
const ENV = process.env.GUIDE_ENV ?? '/tmp/thu-vien-so-guide'
const OUT = process.env.GUIDE_DUMP_DIR ?? ENV
const creds = JSON.parse(readFileSync(join(ENV, 'credentials.json'), 'utf-8'))

test('dump', async ({ page }) => {
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      console.log('console:', m.type(), m.text().slice(0, 200))
  })
  page.on('pageerror', (e) =>
    console.log('pageerror:', e.message.slice(0, 200))
  )
  const user = process.env.GUIDE_USER ?? 'quantri'
  await page.goto('/accounts/login/')
  await page.fill('input[name=login]', user)
  await page.fill('input[name=password]', creds[user])
  await page.click('button[type=submit]')
  await page.waitForURL(/\/documents/)
  for (const url of (process.env.GUIDE_URLS ?? '/documents').split(',')) {
    await page.goto(url)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(Number(process.env.GUIDE_WAIT ?? 800))
    const canvasStats = await page.evaluate(() => {
      const c = document.querySelector(
        'pngx-pdf-viewer canvas'
      ) as HTMLCanvasElement
      if (!c) return 'no canvas'
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let dark = 0
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++
      const r = c.getBoundingClientRect()
      return `dark=${dark} rect=${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)} style=${getComputedStyle(c).visibility}/${getComputedStyle(c).opacity}`
    })
    console.log('canvasStats', canvasStats)
    await page.screenshot({ path: join(OUT, 'dump-shot-plain.png') })
    await page.screenshot({
      path: join(OUT, 'dump-shot-noanim.png'),
      animations: 'disabled',
    })
    const html = await page
      .locator('pngx-app-frame main, main')
      .first()
      .innerHTML()
    writeFileSync(join(OUT, `dump${url.replace(/[/?=&]/g, '_')}.html`), html)
  }
})
