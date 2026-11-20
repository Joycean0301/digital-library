import { Browser, Locator, Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * Takes the screenshots of the user guide. Every element the reader has to
 * click is outlined with a red rounded rectangle and a numbered badge, which
 * matches the numbered steps in src/documents/templates/huong-dan/pages/*.html.
 */

const OUT = join(__dirname, '../../../src/documents/static/huong-dan/img')
const ENV = process.env.GUIDE_ENV ?? '/tmp/thu-vien-so-guide'
const credentials: Record<string, string> = JSON.parse(
  readFileSync(join(ENV, 'credentials.json'), 'utf-8')
)
const only = process.env.GUIDE_ONLY?.split(',')

async function login(
  browser: Browser,
  username: string,
  existing?: Page
): Promise<Page> {
  const page = existing ?? (await (await browser.newContext()).newPage())
  await page.goto('/accounts/login/')
  await page.fill('input[name=login]', username)
  await page.fill('input[name=password]', credentials[username])
  await page.click('button[type=submit]')
  await page.waitForURL(/\/documents/)
  await settle(page)
  return page
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(600)
}

/** Draw numbered boxes around the elements, screenshot, remove them. */
async function shot(
  page: Page,
  name: string,
  boxes: Locator[] = [],
  clip?: Locator
) {
  if (only && !only.some((o) => name.startsWith(o))) return
  const rects = []
  for (const [i, locator] of boxes.entries()) {
    await locator
      .first()
      .scrollIntoViewIfNeeded({ timeout: 4000 })
      .catch(() => {})
    const rect = await locator
      .first()
      .boundingBox({ timeout: 4000 })
      .catch(() => null)
    if (!rect) {
      console.warn(`!! ${name}: box ${i + 1} not found`)
      continue
    }
    rects.push({ ...rect, n: i + 1 })
  }
  await page.evaluate((rects) => {
    const layer = document.createElement('div')
    layer.id = 'guide-overlay'
    // zero-sized container: a full-screen layer over the pdf.js canvas makes
    // Chromium capture that area as transparent
    Object.assign(layer.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      width: '0',
      height: '0',
      pointerEvents: 'none',
    })
    for (const r of rects) {
      const pad = 5
      const box = document.createElement('div')
      Object.assign(box.style, {
        position: 'fixed',
        left: `${r.x - pad}px`,
        top: `${r.y - pad}px`,
        width: `${r.width + 2 * pad}px`,
        height: `${r.height + 2 * pad}px`,
        border: '3px solid #e11d2e',
        borderRadius: '8px',
        boxShadow: '0 0 0 3px rgba(225,29,46,.18)',
        zIndex: '2147483647',
        pointerEvents: 'none',
      })
      const badge = document.createElement('div')
      badge.textContent = String(r.n)
      Object.assign(badge.style, {
        position: 'fixed',
        left: `${Math.max(2, r.x - pad - 13)}px`,
        top: `${Math.max(2, r.y - pad - 13)}px`,
        width: '26px',
        height: '26px',
        borderRadius: '50%',
        background: '#e11d2e',
        color: '#fff',
        font: 'bold 14px sans-serif',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: '0 1px 4px rgba(0,0,0,.35)',
        zIndex: '2147483647',
        pointerEvents: 'none',
      })
      layer.append(box, badge)
    }
    document.body.append(layer)
  }, rects)
  // Headless Chromium captures pdf.js canvases as transparent: lay a copy of
  // each canvas (as an <img>) over it for the screenshot.
  await page.evaluate(() => {
    document.querySelectorAll('canvas').forEach((canvas) => {
      const r = canvas.getBoundingClientRect()
      if (!r.width || !r.height) return
      const img = document.createElement('img')
      img.className = 'guide-canvas-copy'
      img.src = canvas.toDataURL()
      Object.assign(img.style, {
        position: 'fixed',
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
        zIndex: '2147483646',
        pointerEvents: 'none',
      })
      document.body.append(img)
    })
  })
  const options = {
    path: join(OUT, `${name}.png`),
    animations: 'disabled' as const,
  }
  if (clip) {
    const r = await clip.first().boundingBox()
    await page.screenshot({ ...options, clip: grow(r, 12, page) })
  } else {
    await page.screenshot(options)
  }
  await page.evaluate(() => {
    document.getElementById('guide-overlay')?.remove()
    document.querySelectorAll('.guide-canvas-copy').forEach((e) => e.remove())
  })
}

function grow(r, by: number, page: Page) {
  const size = page.viewportSize()
  const x = Math.max(0, r.x - by)
  const y = Math.max(0, r.y - by)
  return {
    x,
    y,
    width: Math.min(size.width - x, r.width + 2 * by),
    height: Math.min(size.height - y, r.height + 2 * by),
  }
}

const sidebarLink = (page: Page, name: string) =>
  page.locator('#sidebarMenu').getByRole('link', { name, exact: false })

test('guide screenshots', async ({ browser, page: adminPage }) => {
  // ---- login page --------------------------------------------------------
  {
    const page = await (await browser.newContext()).newPage()
    await page.goto('/accounts/login/')
    await settle(page)
    await shot(page, 'dang-nhap-1', [
      page.locator('input[name=login]'),
      page.locator('input[name=password]'),
      page.locator('button[type=submit]'),
    ])
  }

  const admin = await login(browser, 'quantri', adminPage)
  const p = admin

  // ---- general layout ----------------------------------------------------
  await p.goto('/documents')
  await settle(p)
  await shot(p, 'giao-dien-1', [
    p.locator('#sidebarMenu'),
    p.locator('pngx-global-search input').first(),
    p.locator('#notificationsDropdown'),
    p.locator('#userDropdown'),
  ])
  await p.locator('#userDropdown').click()
  await p.waitForTimeout(300)
  await shot(p, 'giao-dien-2', [
    p
      .locator('.dropdown-menu.show')
      .getByText(/hồ sơ|profile/i)
      .first(),
    p.locator('.dropdown-menu.show a.guide-menu-link'),
    p.locator('.dropdown-menu.show a[href*="logout"]'),
  ])
  await p.keyboard.press('Escape')

  await p.locator('pngx-global-search input').first().fill('hợp đồng')
  await p.waitForTimeout(1200)
  await shot(p, 'giao-dien-3', [p.locator('pngx-global-search input').first()])
  await p.keyboard.press('Escape')

  // ---- documents list ----------------------------------------------------
  await p.goto('/documents')
  await settle(p)
  await shot(p, 'tai-lieu-1', [
    p.locator('pngx-filter-editor').first(),
    p.locator('label[for=displayModeSmall]').locator('xpath=..'),
    p.getByRole('button', { name: 'Sắp xếp' }).first(),
    p.getByText('Tải tài liệu lên').first(),
  ])
  await p
    .locator('pngx-filter-editor')
    .getByRole('button', { name: /loại tài liệu/i })
    .first()
    .click()
  await p.waitForTimeout(400)
  await shot(p, 'tai-lieu-2', [
    p
      .locator('pngx-filter-editor')
      .getByRole('button', { name: /loại tài liệu/i })
      .first(),
    p
      .locator(
        '.dropdown-menu.show button, .dropdown-menu.show .list-group-item'
      )
      .filter({ hasText: 'Hợp đồng' })
      .first(),
  ])
  await p.keyboard.press('Escape')
  await p.goto('/documents')
  await settle(p)
  const firstCard = p.locator('.document-card').first()
  await firstCard.hover()
  await firstCard.locator('.document-card-check').first().click({ force: true })
  await p.waitForTimeout(400)
  await shot(p, 'tai-lieu-3', [
    firstCard,
    p.locator('pngx-bulk-editor').first(),
  ])
  await p.keyboard.press('Escape')

  // ---- document details ----------------------------------------------------
  const contract = '/documents/1/details'
  // a fresh session, so the sidebar shows only this open document
  const d = await login(browser, 'quantri')
  await d.goto(contract)
  await settle(d)
  // let pdf.js render the preview
  await d
    .locator('pngx-pdf-viewer canvas, pngx-pdf-viewer .page')
    .first()
    .waitFor({ timeout: 15000 })
    .catch(() => console.warn('!! pdf preview did not render'))
  await d.waitForTimeout(4000)
  await shot(d, 'chi-tiet-1', [
    d.locator('pngx-document-detail ul.nav-underline').first(),
    d.getByRole('button', { name: 'Toàn màn hình' }).first(),
    d.getByRole('button', { name: 'Tải về máy' }).first(),
    d.getByRole('button', { name: 'Lưu thay đổi' }).first(),
  ])
  for (const [tab, name] of [
    [/ghi chú|notes/i, 'chi-tiet-2'],
    [/liên quan|related/i, 'chi-tiet-3'],
    [/phân quyền|permissions/i, 'chi-tiet-5'],
    [/lịch sử|history/i, 'chi-tiet-6'],
  ] as const) {
    const link = d
      .locator('pngx-document-detail ul.nav-underline .nav-link')
      .filter({ hasText: tab })
      .first()
    if (!(await link.count())) continue
    await link.click()
    await d.waitForTimeout(500)
    await shot(d, name, [link])
  }

  // the citation of the article
  await d.goto('/documents/5/details')
  await settle(d)
  const citationTab = d
    .locator('pngx-document-detail ul.nav-underline .nav-link')
    .filter({ hasText: /trích dẫn|citation/i })
    .first()
  await citationTab.click()
  await d.waitForTimeout(800)
  await shot(d, 'chi-tiet-4', [
    citationTab,
    d
      .locator('pngx-document-detail .tab-content button')
      .filter({ hasText: /sao chép|copy/i })
      .first(),
  ])

  // ---- upload ----------------------------------------------------------------
  await p.goto('/upload')
  await settle(p)
  await shot(p, 'tai-len-1', [
    p
      .locator('.nav-link')
      .filter({ hasText: /đơn|single/i })
      .first(),
    p.locator('pngx-upload-file-widget').first(),
  ])
  await p
    .locator('.nav-link')
    .filter({ hasText: /hàng loạt|bulk/i })
    .first()
    .click()
  await p.waitForTimeout(500)
  await shot(p, 'tai-len-2', [
    p.locator('.download-template'),
    p.locator('.folder-input'),
    p.locator('.sheet-input'),
    p.locator('.check-rows'),
  ])

  // ---- sidebar categories, analytics, assistant --------------------------
  await p.goto('/documents')
  await settle(p)
  await shot(
    p,
    'danh-muc-tai-lieu-1',
    [
      p.locator('.document-types-group .attributes-row'),
      p.locator('.document-type-link').first(),
    ],
    p.locator('#sidebarMenu')
  )
  await p.locator('.document-type-link').first().click()
  await settle(p)
  await shot(p, 'danh-muc-tai-lieu-2', [
    p.locator('.document-type-link.active'),
    p
      .locator('pngx-filter-editor')
      .getByRole('button', { name: /loại tài liệu/i })
      .first(),
  ])

  await p.goto('/analytics')
  await settle(p)
  await p.waitForTimeout(1500)
  await shot(p, 'phan-tich-1')

  await p.goto('/assistant')
  await settle(p)
  await shot(p, 'tro-ly-ai-1', [
    p.locator('.composer').first(),
    p.locator('.suggestion').first(),
  ])
  await p.locator('.suggestion').nth(2).click()
  await p.waitForTimeout(6000)
  await shot(p, 'tro-ly-ai-2', [
    p.locator('.assistant-links a').first(),
    p.locator('.new-chat'),
  ])

  // ---- saved views, attributes, admin --------------------------------------
  await p.goto('/savedviews')
  await settle(p)
  await shot(p, 'bo-loc-da-luu-1', [
    p
      .locator(
        'pngx-saved-views .card, pngx-saved-views li, pngx-saved-views form'
      )
      .first(),
  ])
  await p.goto('/documents?tags__id__all=1')
  await settle(p)
  await p.getByRole('button', { name: 'Bộ lọc', exact: true }).first().click()
  await p.waitForTimeout(400)
  await shot(p, 'bo-loc-da-luu-2', [
    p.getByRole('button', { name: 'Bộ lọc', exact: true }).first(),
    p.getByText('Lưu dưới dạng...').first(),
  ])
  await p.keyboard.press('Escape')

  await p.goto('/attributes/tags')
  await settle(p)
  await shot(p, 'thuoc-tinh-1', [
    p
      .locator('.nav-link')
      .filter({ hasText: 'Nhãn' })
      .first()
      .locator('xpath=ancestor::ul[1]'),
    p.getByRole('button', { name: 'Tạo', exact: true }).first(),
    p.getByRole('button', { name: 'Chỉnh sửa' }).first(),
  ])
  await p.goto('/attributes/customfields')
  await settle(p)
  await shot(p, 'truong-tuy-chinh-1', [
    p.locator('.nav-link').filter({ hasText: 'Trường tùy chỉnh' }).first(),
    p.getByRole('button', { name: 'Thêm trường' }).first(),
  ])

  await p.goto('/usersgroups')
  await settle(p)
  await shot(p, 'nguoi-dung-nhom-1', [
    p.getByRole('button', { name: 'Thêm Người dùng' }).first(),
    p.getByRole('button', { name: 'Nhập người dùng' }).first(),
    p.getByRole('button', { name: 'Thêm Nhóm' }).first(),
    p.getByRole('button', { name: 'Chỉnh sửa' }).first(),
  ])
  await p.getByRole('button', { name: 'Chỉnh sửa' }).first().click()
  await p.waitForTimeout(800)
  await shot(p, 'nguoi-dung-nhom-2', [
    p.locator('.modal pngx-help-tip').first(),
    p.locator('.modal pngx-permissions-select').first(),
  ])
  await p.locator('.modal pngx-permissions-select').scrollIntoViewIfNeeded()
  await shot(p, 'nguoi-dung-nhom-3', [
    p.locator('.modal pngx-permissions-select .row-help').first(),
    p.locator('.modal pngx-permissions-select input[type=checkbox]').nth(6),
  ])
  await p
    .locator('.modal-footer button')
    .filter({ hasText: /hủy|đóng|cancel/i })
    .first()
    .click()
  await p.waitForTimeout(600)
  await p.getByRole('button', { name: 'Nhập người dùng' }).first().click()
  await p.waitForTimeout(600)
  await shot(p, 'nguoi-dung-nhom-4', [
    p.locator('.modal .download-template'),
    p.locator('.modal #bulk-user-file'),
    p.locator('.modal .check-file'),
    p.locator('.modal .create-users'),
  ])
  await p
    .locator('.modal-footer button')
    .filter({ hasText: /hủy|đóng|cancel/i })
    .first()
    .click()

  for (const [url, name] of [
    ['/settings', 'cai-dat-1'],
    ['/config', 'cau-hinh-1'],
    ['/tasks', 'tac-vu-1'],
    ['/logs', 'nhat-ky-1'],
  ]) {
    await p.goto(url)
    await settle(p)
    await shot(p, name, [
      p
        .locator('pngx-page-header .guide-link, pngx-page-header button[title]')
        .first(),
    ])
  }

  await p.goto('/trash')
  await settle(p)
  await shot(p, 'thung-rac-1', [
    sidebarLink(p, 'Thùng rác'),
    p.getByRole('button', { name: 'Khôi phục', exact: true }).first(),
    p.getByRole('button', { name: 'Xóa bỏ', exact: true }).first(),
    p.getByRole('button', { name: 'Dọn thùng rác' }).first(),
  ])

  // ---- approver: notifications, queue, duplicates --------------------------
  const approver = await login(browser, 'pheduyet')
  await approver.locator('#notificationsDropdown').click()
  await approver.waitForTimeout(500)
  await shot(approver, 'thong-bao-1', [
    approver.locator('.unread-badge'),
    approver.locator('.notification-item').first(),
    approver.locator('.mark-all-read'),
  ])
  await approver.keyboard.press('Escape')

  await approver.goto('/approvals')
  await settle(approver)
  await shot(approver, 'phe-duyet-1', [
    sidebarLink(approver, 'Hàng chờ duyệt'),
    approver.getByText(/Có thể trùng lặp/).first(),
    approver.getByRole('button', { name: 'Duyệt', exact: true }).first(),
    approver.getByRole('button', { name: 'Từ chối', exact: true }).first(),
  ])
  await approver
    .getByRole('button', { name: 'Từ chối', exact: true })
    .first()
    .click()
  await approver.waitForTimeout(500)
  await approver
    .locator('.modal textarea')
    .fill('Thiếu chữ ký của lãnh đạo phòng.')
  await shot(approver, 'phe-duyet-2', [
    approver.locator('.modal textarea'),
    approver.locator('.modal .btn-danger'),
  ])
  await approver
    .locator('.modal-footer button')
    .filter({ hasText: /hủy|cancel/i })
    .first()
    .click()

  await approver.goto('/duplicates')
  await settle(approver)
  await shot(approver, 'trung-lap-1', [
    sidebarLink(approver, 'Trùng lặp'),
    approver.locator('.duplicate-row .similarity').first(),
    approver.locator('.ignore-pair').first(),
    approver.locator('.delete-toggle').first(),
  ])

  // ---- normal user: upload result, rejected notification, trash -----------
  const staff = await login(browser, 'nhanvien')
  await staff.locator('#notificationsDropdown').click()
  await staff.waitForTimeout(500)
  await shot(staff, 'thong-bao-2', [
    staff.locator('.notification-item').first(),
  ])
  await staff.keyboard.press('Escape')
})
