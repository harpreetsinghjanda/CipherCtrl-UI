import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import test from 'node:test'

import { chromium } from 'playwright'
const origin = process.env.CIPHERCTRL_ORIGIN ?? 'http://localhost:4200'
const screenshots = process.env.CIPHERCTRL_SCREENSHOTS
const channel = process.env.CIPHERCTRL_E2E_CHANNEL
const assetUrl = /\/cryptobom\/[a-f0-9-]{36}/

async function signIn(page, route) {
  await page.goto(origin + route)
  await page.getByRole('heading', { name: 'Sign in to CipherCtrl' }).waitFor()
  await page.getByRole('link', { name: 'Sign in', exact: true }).click()
}

async function snapshot(page, name) {
  if (!screenshots) return
  await mkdir(screenshots, { recursive: true })
  await page.screenshot({ path: screenshots + '/' + name + '.png', fullPage: !name.includes('asset-sheet'), animations: 'disabled' })
}

test('Analyst can sign in, open inventory, navigate all sections and sign out', { timeout: 180_000 }, async () => {
  const browser = await chromium.launch({ channel })
  try {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await signIn(page, '/cryptobom?limit=10')
    await page.getByRole('heading', { name: 'CryptoBOM' }).waitFor()
    await page.reload()
    const table = page.getByRole('region', { name: 'CryptoBOM assets' })
    const asset = table.getByRole('link').first()
    await asset.waitFor()
    assert.match(await page.getByRole('status').last().textContent(), /Showing 1–10 of/)
    await snapshot(page, 'inventory-light-desktop')
    await page.getByRole('link', { name: 'Next', exact: true }).click()
    await page.waitForURL(/offset=10/)
    await page.getByText(/Showing 11–20 of/).waitFor()
    await page.getByRole('link', { name: 'Previous', exact: true }).click()
    await page.getByText(/Showing 1–10 of/).waitFor()
    const originalAsset = await asset.getAttribute('href')
    await asset.click()
    await page.waitForURL(assetUrl)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('heading', { name: 'Algorithm uses' }).waitFor()
    await snapshot(page, 'asset-sheet-light-desktop')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(href => document.activeElement?.getAttribute('href') === href, originalAsset)
    await asset.click()
    await dialog.waitFor()
    await page.goBack()
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(href => document.activeElement?.getAttribute('href') === href, originalAsset)
    await page.goto(origin + originalAsset)
    await dialog.getByRole('heading', { name: 'Algorithm uses' }).waitFor()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await dialog.waitFor({ state: 'hidden' })

    await page.getByRole('link', { name: 'Applications', exact: true }).click()
    await page.getByText('No assets reported for this view.').waitFor()
    await page.getByRole('link', { name: 'All assets', exact: true }).click()
    const firstName = await asset.evaluate(link => link.firstChild?.textContent)
    await page.getByRole('searchbox', { name: 'Search assets' }).fill(firstName)
    await page.getByRole('button', { name: 'Apply' }).click()
    await page.waitForURL(url => url.searchParams.get('q') === firstName && !url.searchParams.has('offset'))
    await asset.waitFor()
    await page.getByRole('button', { name: 'Clear' }).click()
    await page.waitForURL(url => !url.searchParams.has('q'))

    await page.getByRole('link', { name: 'Overview', exact: true }).click()
    await page.getByRole('heading', { name: 'Algorithms in use' }).waitFor()
    const riskChart = page.getByRole('figure', { name: 'Asset risk distribution by severity' })
    await riskChart.locator('.recharts-pie-sector').first().waitFor()
    assert.equal(await riskChart.getByRole('listitem').count(), 4)
    const rankedChart = page.getByRole('figure', { name: 'Algorithms ranked by asset count' })
    const rankedCounts = await rankedChart.locator('ol li > span:last-child').allTextContents()
    assert.ok(rankedCounts.length > 1 && rankedCounts.length <= 10)
    const counts = rankedCounts.map(label => Number(label.match(/^\s*([\d,]+)/)?.[1].replaceAll(',', '')))
    assert.deepEqual(counts, [...counts].sort((a, b) => b - a))
    await snapshot(page, 'overview-light-desktop')
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await snapshot(page, 'overview-dark-desktop')
    await page.getByRole('button', { name: 'Switch to light mode' }).click()
    await page.getByRole('link', { name: /Quantum-vulnerable/ }).click()
    await page.waitForURL(/quantum=vulnerable/)
    const quantum = page.getByLabel('Quantum', { exact: true })
    await quantum.waitFor()
    assert.equal(await quantum.inputValue(), 'vulnerable')

    await page.getByRole('link', { name: 'Discovery Center' }).click()
    await page.getByRole('heading', { name: 'Connected sources' }).waitFor()
    assert.equal(await page.getByText('Connection status unavailable').count(), 6)
    await snapshot(page, 'discovery-light-desktop')
    for (const [tab, label] of [['code', 'Code'], ['network', 'Network'], ['iam', 'IAM'], ['cloud-kms', 'Cloud & KMS'], ['infrastructure', 'Infrastructure']]) {
      await page.locator('nav[aria-label="Discovery views"]').getByRole('link', { name: label, exact: true }).click()
      await page.waitForURL('**/discovery/' + tab)
      await page.getByRole('region', { name: label + ' assets' }).waitFor()
    }
    await page.goto(origin + '/discovery?limit=5&offset=5')
    await page.waitForURL('**/discovery/scans?limit=5&offset=5')
    await page.getByRole('region', { name: 'Scan history' }).waitFor()

    await page.getByRole('link', { name: 'Crypto Graph' }).click()
    const node = page.locator('[aria-label="Crypto asset nodes"]').getByRole('button').first()
    await node.click()
    assert.equal(await node.getAttribute('aria-pressed'), 'true')
    await page.getByRole('button', { name: 'Clear selection' }).click()
    await page.waitForFunction(() => document.activeElement?.closest('[aria-label="Crypto asset nodes"]'))
    await snapshot(page, 'graph-light-desktop')

    await page.getByRole('link', { name: 'Risk Prioritization' }).click()
    await page.getByRole('heading', { name: 'Reported factors' }).waitFor()
    await page.locator('table').getByRole('button').nth(1).click()
    await page.getByRole('link', { name: 'Integrations' }).click()
    await page.getByRole('heading', { name: 'Connector catalogue' }).waitFor()
    await page.getByRole('table').waitFor()
    await page.getByRole('link', { name: 'Reports', exact: true }).click()
    for (const [name, filename] of [['Download CycloneDX CBOM JSON', 'cipherctrl-cbom.json'], ['Download Certificate Expiry & Algorithm CSV', 'cipherctrl-certificate-expiry-algorithm.csv']]) {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name, exact: true }).click()])
      assert.equal(download.suggestedFilename(), filename)
      assert.equal(await download.failure(), null)
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await page.getByRole('dialog').getByRole('link', { name: 'Overview', exact: true }).click()
    await page.getByRole('heading', { name: 'Algorithms in use' }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await snapshot(page, 'overview-light-mobile')
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    for (const [path, title, name] of [['overview', 'Algorithms in use', 'overview'], ['discovery', 'Connected sources', 'discovery'], ['graph', 'Relationships', 'graph']]) {
      await page.goto(origin + '/' + path)
      await page.getByRole('heading', { name: title }).waitFor()
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await snapshot(page, name + '-dark-mobile')
    }
    await page.goto(origin + originalAsset)
    await dialog.getByRole('heading', { name: 'Algorithm uses' }).waitFor()
    assert.equal(Math.round((await dialog.boundingBox()).width), 390)
    await snapshot(page, 'asset-sheet-dark-mobile')
    await dialog.getByRole('button', { name: 'Close' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await snapshot(page, 'inventory-dark-mobile')
    await page.getByRole('button', { name: 'Sign out' }).click()
    await page.getByRole('heading', { name: 'Sign in to CipherCtrl' }).waitFor()
    assert.equal((await page.request.get(origin + '/api/session')).status(), 401)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})

test('protected 403 keeps the session and 401 clears it with the return path', { timeout: 90_000 }, async () => {
  const browser = await chromium.launch({ channel })
  try {
    const page = await browser.newPage()
    await signIn(page, '/overview')
    await page.getByRole('heading', { name: 'Algorithms in use' }).waitFor()
    await page.route('**/api/graph', route => route.fulfill({ status: 403 }))
    await page.getByRole('link', { name: 'Crypto Graph' }).click()
    await page.getByRole('alert').filter({ hasText: 'Access denied.' }).waitFor()
    await page.getByRole('button', { name: 'Sign out' }).waitFor()
    await page.route('**/api/risk', route => route.fulfill({ status: 401 }))
    await page.getByRole('link', { name: 'Risk Prioritization' }).click()
    await page.getByRole('heading', { name: 'Sign in to CipherCtrl' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('returnTo'), '/risk')
  } finally {
    await browser.close()
  }
})

test('a missing feature flag removes navigation and blocks direct entry', { timeout: 90_000 }, async () => {
  const browser = await chromium.launch({ channel })
  try {
    const page = await browser.newPage()
    await page.route('**/api/config/features', async route => {
      const response = await route.fetch()
      const flags = await response.json()
      delete flags['nav.reports']
      await route.fulfill({ response, json: flags })
    })
    await signIn(page, '/reports')
    await page.getByRole('heading', { name: 'Page unavailable' }).waitFor()
    assert.equal(await page.getByRole('link', { name: 'Reports', exact: true }).count(), 0)
  } finally {
    await browser.close()
  }
})


test('advertised expiry clears protected content and preserves the return path', { timeout: 90_000 }, async () => {
  const browser = await chromium.launch({ channel })
  try {
    const page = await browser.newPage()
    await page.clock.install()
    await page.route('**/api/session', async route => {
      const response = await route.fetch()
      if (!response.ok()) return route.fulfill({ response })
      const session = await response.json()
      session.expiresAt = new Date(Date.now() + 60_000).toISOString()
      await route.fulfill({ response, json: session })
    })
    await signIn(page, '/overview')
    await page.getByRole('heading', { name: 'Algorithms in use' }).waitFor()
    await page.clock.fastForward(61_000)
    await page.getByRole('heading', { name: 'Sign in to CipherCtrl' }).waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Algorithms in use' }).count(), 0)
    assert.equal(new URL(page.url()).searchParams.get('returnTo'), '/overview')
  } finally {
    await browser.close()
  }
})
