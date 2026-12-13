import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'

const FIXTURE_3A =
  'MSH#^~\\&#LAB_LEGACY#PIPE_ER#CORE_ENG#HOSP#20261212023100##ORU^R01#MSG3001#P#2.5.1######ASCII\n' +
  'PID#1##MRN-77310^^^HOSP^MR##PATEL^ARJUN##19840522#M\n' +
  'OBX#1#ST#882-1^BLOOD TYPE^LN##O-######F\n'

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
  })
  return errors
}

async function waitForEngine(page: Page, url = './'): Promise<void> {
  await page.goto(url)
  await page.getByTestId('shell').waitFor({ state: 'visible' })
  await page.getByTestId('stat-clock').waitFor({ state: 'visible' })
  await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
}

async function advance(page: Page, totalMs: number): Promise<void> {
  for (let elapsed = 0; elapsed < totalMs; elapsed += 200) {
    await page.clock.runFor(200)
  }
}

async function triageLoop(page: Page, mode: 'win' | 'bounceRepairables', maxSteps = 80): Promise<string> {
  const endCard = page.getByTestId('end-card')
  for (let step = 0; step < maxSteps; step++) {
    if (await endCard.isVisible()) {
      return (await endCard.getAttribute('data-status')) ?? ''
    }

    const cards = page.locator('[data-testid^="queue-card-"]')
    const count = await cards.count()
    if (count === 0) {
      await advance(page, 600)
      continue
    }

    const diags = page.locator('[data-testid^="xray-diag-"]')
    const diagCount = await diags.count()
    const codes: string[] = []
    for (let i = 0; i < diagCount; i++) {
      const tid = await diags.nth(i).getAttribute('data-testid')
      if (tid) codes.push(tid.replace('xray-diag-', ''))
    }

    const unrepairable = [
      'EMPTY_MESSAGE',
      'MLLP_UNTERMINATED',
      'MLLP_MISSING_START_BLOCK',
      'MISSING_MSH',
      'MALFORMED_MSH',
      'MISSING_MESSAGE_TYPE',
      'MISSING_CONTROL_ID',
      'MISSING_PATIENT_ID',
      'INVALID_UTF8_BYTE',
    ].some((c) => codes.includes(c))
    const hasCustomDelim = codes.includes('NON_STANDARD_DELIMITER')
    const hasStrayPipe = codes.includes('UNESCAPED_FIELD_SEP')
    const hasWin1252 = codes.includes('INVALID_ASCII_BYTE')
    const hasDrift = codes.includes('SCHEMA_DRIFT_EXTRA_SEP')

    if (mode === 'bounceRepairables') {
      if (unrepairable || hasStrayPipe || hasCustomDelim || hasWin1252 || hasDrift) {
        await page.keyboard.press('q')
      } else {
        await page.keyboard.press('a')
      }
      await advance(page, 400)
      continue
    }

    if (unrepairable) {
      await page.keyboard.press('q')
      await advance(page, 300)
      continue
    }

    if (hasCustomDelim) {
      const normBtn = page.getByTestId('patch-btn-NormalizeMshDelimiters')
      if (await normBtn.isVisible()) {
        await normBtn.click()
        await advance(page, 200)
        continue
      }
    }

    if (hasStrayPipe) {
      const sanBtn = page.getByTestId('btn-sanitizer')
      if ((await sanBtn.getAttribute('aria-pressed')) !== 'true') {
        await page.keyboard.press('s')
      }
      const flagged = page.locator('[data-testid="xray-surface"] .sev3, [data-testid="xray-surface"] .sev2').first()
      await flagged.click()
      await advance(page, 200)
      continue
    }

    if (hasWin1252) {
      const patch = page.getByTestId('patch-btn-TranscodeWin1252ToAscii')
      if (await patch.isVisible()) {
        await patch.click()
        await advance(page, 200)
        continue
      }
    }

    if (hasDrift) {
      const trimPatch = page.getByTestId('patch-btn-TrimExtraSeparator')
      if ((await trimPatch.isVisible()) && (await trimPatch.isEnabled())) {
        await trimPatch.click()
        await advance(page, 200)
        continue
      }
    }

    await page.keyboard.press('a')
    await advance(page, 300)
  }

  return (await endCard.isVisible()) ? ((await endCard.getAttribute('data-status')) ?? '') : 'TIMEOUT'
}

test.describe('Pipe ER QA Matrix', () => {
  test('viewports: desktop sizes have no overflow, 2560 centers 1920px shell, <1024 notice & usable', async ({ page }) => {
    const errors = watchErrors(page)
    await waitForEngine(page)

    for (const vp of [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
      { width: 2560, height: 1440 },
    ]) {
      await page.setViewportSize(vp)
      await expect(page.getByTestId('viewport-notice')).toBeHidden()
      const metrics = await page.evaluate(() => {
        const doc = document.documentElement
        const shell = document.querySelector('[data-testid="shell"]')!.getBoundingClientRect()
        const footer = document.querySelector('[data-testid="footer"]')!.getBoundingClientRect()
        const notice = document.querySelector('[data-testid="hl7-notice"]')!.getBoundingClientRect()
        const deck = document.querySelector('[data-testid="action-deck"]')!.getBoundingClientRect()
        const pause = document.querySelector('[data-testid="btn-pause"]')!.getBoundingClientRect()
        return {
          scrollWidth: doc.scrollWidth,
          clientWidth: doc.clientWidth,
          shellWidth: shell.width,
          shellLeft: shell.left,
          footerBottom: footer.bottom,
          noticeRight: notice.right,
          deckBottom: deck.bottom,
          pauseRight: pause.right,
          vpHeight: window.innerHeight,
          vpWidth: window.innerWidth,
        }
      })

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth)
      expect(metrics.footerBottom).toBeLessThanOrEqual(metrics.vpHeight + 1)
      expect(metrics.noticeRight).toBeLessThanOrEqual(metrics.vpWidth + 1)
      expect(metrics.pauseRight).toBeLessThanOrEqual(metrics.vpWidth + 1)
      expect(metrics.deckBottom).toBeLessThanOrEqual(metrics.vpHeight)

      if (vp.width === 2560) {
        expect(Math.round(metrics.shellWidth)).toBe(1920)
        expect(Math.round(metrics.shellLeft)).toBe((2560 - 1920) / 2)
      }
    }

    // Also check Shift 4 (with Debt stat) at 1280x720 and Shift 1 at minimum 1024x720 desktop width
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('stat-debt').waitFor({ state: 'visible' })
    expect(await page.evaluate(() => document.querySelector('[data-testid="btn-pause"]')!.getBoundingClientRect().right)).toBeLessThanOrEqual(1280)
    await page.setViewportSize({ width: 1024, height: 720 })
    await page.getByTestId('shift-tab-1').click()
    await page.getByTestId('stat-clock').waitFor({ state: 'visible' })
    expect(await page.evaluate(() => document.querySelector('[data-testid="btn-pause"]')!.getBoundingClientRect().right)).toBeLessThanOrEqual(1024)

    // Below 1024px: amber desktop notice shows, main collapses to 1 column & controls stay usable
    await page.setViewportSize({ width: 900, height: 720 })
    await expect(page.getByTestId('viewport-notice')).toBeVisible()
    const narrow = await page.evaluate(() => {
      const main = document.querySelector('main.main')!.getBoundingClientRect()
      const notice = document.querySelector('[data-testid="viewport-notice"]')!.getBoundingClientRect()
      const pause = document.querySelector('[data-testid="btn-pause"]')!.getBoundingClientRect()
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        mainHeight: main.height,
        noticeHeight: notice.height,
        pauseRight: pause.right,
      }
    })
    expect(narrow.scrollWidth).toBeLessThanOrEqual(narrow.clientWidth)
    expect(narrow.noticeHeight).toBeGreaterThan(20)
    expect(narrow.noticeHeight).toBeLessThan(100)
    expect(narrow.mainHeight).toBeGreaterThan(300)
    expect(narrow.pauseRight).toBeLessThanOrEqual(900)
    await expect(page.getByTestId('btn-aa')).toBeVisible()
    expect(errors).toEqual([])
  })

  test('keyboard, repeat guard, focus rings, input isolation, and glyphs', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    // Advance so Shift 1 has 2+ messages queued
    await advance(page, 6200)
    const cards = page.locator('[data-testid^="queue-card-"]')
    await expect(cards).toHaveCount(2)

    // J / K and ArrowDown / ArrowUp move selection
    const firstId = await cards.nth(0).getAttribute('data-msg-id')
    const secondId = await cards.nth(1).getAttribute('data-msg-id')
    expect(firstId).not.toBe(secondId)
    await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true')

    await page.keyboard.press('j')
    await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('k')
    await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('ArrowUp')
    await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true')

    // Held key (repeat: true) must NOT stamp the queue
    await page.evaluate(() => {
      for (let i = 0; i < 5; i++) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', repeat: true, bubbles: true, cancelable: true }))
      }
    })
    await expect(cards).toHaveCount(2)

    // '/' and "'" outside inputs call preventDefault; Space pauses without scrolling
    const prevented = await page.evaluate(() => {
      const slash = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })
      const quote = new KeyboardEvent('keydown', { key: "'", bubbles: true, cancelable: true })
      const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
      const r1 = !window.dispatchEvent(slash)
      const r2 = !window.dispatchEvent(quote)
      const r3 = !window.dispatchEvent(space)
      return { slash: r1, quote: r2, space: r3 }
    })
    expect(prevented).toEqual({ slash: true, quote: true, space: true })
    await expect(page.getByTestId('paused-note')).toBeVisible()
    // Unpause with Space
    await page.keyboard.press(' ')
    await expect(page.getByTestId('paused-note')).toBeHidden()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)

    // X toggles raw/hex
    await page.keyboard.press('x')
    await expect(page.getByTestId('xray-hexrow').first()).toBeVisible()
    await page.keyboard.press('x')
    await expect(page.getByTestId('xray-hexrow')).toHaveCount(0)

    // A / E / Q act on selected message; state glyphs present (✔ ▲ ✖)
    await page.keyboard.press('a')
    await expect(page.getByTestId('last-action-ack')).toContainText('MSA|AA')
    await expect(page.getByTestId('last-action-toast')).toContainText('✔')
    await expect(page.getByTestId('floor-live')).toContainText('✔')

    // Message 2 in Shift 1 is missing PID-3 -> E rejects with AE
    await page.keyboard.press('e')
    await expect(page.getByTestId('last-action-ack')).toContainText('MSA|AE')
    await advance(page, 6200)
    // Message 3 -> Q quarantines
    await page.keyboard.press('q')
    await expect(page.getByTestId('last-action-toast')).toContainText('Poison pill caught')

    // S toggles Sanitizer in Shift 2 (and does NOT toggle while paused)
    await page.getByTestId('shift-tab-2').click()
    await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    await page.keyboard.press('s')
    await expect(page.getByTestId('btn-sanitizer')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('s')
    await expect(page.getByTestId('btn-sanitizer')).toHaveAttribute('aria-pressed', 'false')

    await page.keyboard.press(' ')
    await expect(page.getByTestId('paused-note')).toBeVisible()
    await page.keyboard.press('s')
    await expect(page.getByTestId('btn-sanitizer')).toHaveAttribute('aria-pressed', 'false')

    // M toggles Mute
    const muteBefore = await page.getByTestId('btn-mute').getAttribute('aria-pressed')
    await page.keyboard.press('m')
    const muteAfter = await page.getByTestId('btn-mute').getAttribute('aria-pressed')
    expect(muteAfter).not.toBe(muteBefore)
    await page.keyboard.press('m')

    // R shows/hides pipeline in Shift 4; typing in Pipeline Builder inputs triggers no shortcuts
    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.keyboard.press('r')
    await expect(page.getByTestId('btn-show-pipeline')).toBeVisible()
    await page.keyboard.press('r')
    await expect(page.getByTestId('pipeline-builder')).toBeVisible()

    await page.getByTestId('pipeline-add-escape').click()
    const segInput = page.getByTestId('pipeline-seg-0')
    await segInput.click()
    const mutePreInput = await page.getByTestId('btn-mute').getAttribute('aria-pressed')
    await page.keyboard.type('mxr ')
    expect(await page.getByTestId('btn-mute').getAttribute('aria-pressed')).toBe(mutePreInput)
    await expect(page.getByTestId('xray-hexrow')).toHaveCount(0)
    await expect(page.getByTestId('paused-note')).toBeVisible()
    await expect(page.getByTestId('pipeline-builder')).toBeVisible()

    // Numeric input lets user backspace and retype without snapping to 1 prematurely
    const numInput = page.getByTestId('pipeline-num-0')
    await numInput.click()
    await numInput.fill('')
    await expect(numInput).toHaveValue('')
    await numInput.type('5')
    await expect(numInput).toHaveValue('5')

    // V toggles Vendor pager in Shift 5 and displays ℹ glyph on PROPRIETARY_Z_SEGMENT
    await page.getByTestId('shift-tab-5').click()
    await page.getByTestId('vendor-chat').waitFor({ state: 'visible' })
    await page.keyboard.press(' ')
    await advance(page, 3200)
    await page.locator('[data-testid^="queue-card-"]').nth(1).click()
    await expect(page.getByTestId('xray-diag-PROPRIETARY_Z_SEGMENT')).toContainText('ℹ')
    await page.keyboard.press('v')
    await expect(page.getByTestId('btn-pager')).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('v')
    await expect(page.getByTestId('btn-pager')).toHaveAttribute('aria-expanded', 'true')

    // Focus rings visible on tab-focused buttons/inputs
    await page.getByTestId('shift-tab-1').focus()
    const ringStyle = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      return el ? getComputedStyle(el).outlineStyle : ''
    })
    expect(ringStyle).not.toBe('none')

    // Sandbox: typing in textarea never triggers X hex or other shortcuts; X outside toggles hex
    await page.getByTestId('tab-sandbox').click()
    const box = page.getByTestId('sandbox-input')
    await box.click()
    await page.keyboard.type('x')
    await expect(page.getByTestId('xray-hexrow')).toHaveCount(0)
    await box.blur()
    await page.getByTestId('tab-sandbox').focus()
    await page.keyboard.press('x')
    await expect(page.getByTestId('xray-hexrow').first()).toBeVisible()
    await page.keyboard.press('x')

    expect(errors).toEqual([])
  })

  test('audio: lazy unlock on gesture, clickless mute persistence, visibility recovery, alarm hysteresis', async ({ page }) => {
    const errors = watchErrors(page)
    await page.addInitScript(() => {
      const state = {
        contexts: 0,
        resumes: 0,
        oscillators: 0,
        periodicWaves: 0,
        ramps: [] as number[],
        forcedState: 'running',
      }
      ;(window as unknown as { __audioProbe: typeof state }).__audioProbe = state
      const RealAC = window.AudioContext
      const RealOsc = window.OscillatorNode
      const RealParam = window.AudioParam

      const origRamp = RealParam.prototype.linearRampToValueAtTime
      RealParam.prototype.linearRampToValueAtTime = function (value: number, endTime: number) {
        state.ramps.push(value)
        return origRamp.call(this, value, endTime)
      }

      class WrappedOsc extends RealOsc {
        constructor(ctx: AudioContext, opts?: OscillatorOptions) {
          super(ctx, opts)
          state.oscillators++
        }
      }
      window.OscillatorNode = WrappedOsc as unknown as typeof OscillatorNode

      class WrappedAC extends RealAC {
        constructor(opts?: AudioContextOptions) {
          super(opts)
          state.contexts++
        }
        override get state(): AudioContextState {
          return state.forcedState as AudioContextState
        }
        override resume(): Promise<void> {
          state.resumes++
          state.forcedState = 'running'
          return Promise.resolve()
        }
        override createPeriodicWave(real: Float32Array, imag: Float32Array, constraints?: PeriodicWaveConstraints): PeriodicWave {
          state.periodicWaves++
          return super.createPeriodicWave(real, imag, constraints)
        }
      }
      window.AudioContext = WrappedAC as unknown as typeof AudioContext
    })

    await page.clock.install()
    await waitForEngine(page)

    // Before first gesture: zero AudioContexts or oscillators created
    await advance(page, 1000)
    const before = await page.evaluate(() => (window as unknown as { __audioProbe: { contexts: number; oscillators: number } }).__audioProbe)
    expect(before.contexts).toBe(0)
    expect(before.oscillators).toBe(0)

    // First gesture unlocks AudioContext & stamping fires sound
    await page.keyboard.press('a')
    const after = await page.evaluate(() => (window as unknown as { __audioProbe: { contexts: number; oscillators: number } }).__audioProbe)
    expect(after.contexts).toBe(1)
    expect(after.oscillators).toBeGreaterThan(0)

    // Mute ramps smoothly to 0 and persists across reload
    await page.getByTestId('btn-mute').click()
    await expect(page.getByTestId('btn-mute')).toHaveAttribute('aria-pressed', 'true')
    const ramps = await page.evaluate(() => (window as unknown as { __audioProbe: { ramps: number[] } }).__audioProbe.ramps)
    expect(ramps).toContain(0)
    expect(await page.evaluate(() => localStorage.getItem('pipe-er:muted'))).toBe('1')

    await page.reload()
    await page.getByTestId('btn-mute').waitFor({ state: 'visible' })
    await expect(page.getByTestId('btn-mute')).toHaveAttribute('aria-pressed', 'true')
    // Unmute for alarm hysteresis test
    await page.getByTestId('btn-mute').click()
    await expect(page.getByTestId('btn-mute')).toHaveAttribute('aria-pressed', 'false')

    // Visibility recovery resumes suspended AudioContext
    await page.evaluate(() => {
      const p = (window as unknown as { __audioProbe: { forcedState: string } }).__audioProbe
      p.forcedState = 'suspended'
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const resumed = await page.evaluate(() => (window as unknown as { __audioProbe: { resumes: number } }).__audioProbe.resumes)
    expect(resumed).toBeGreaterThanOrEqual(1)

    // Alarm hysteresis: let Shift 1 fill to 75% (6/8) and 100% (8/8) without handling -> fires once per threshold (2 total)
    await advance(page, 50000)
    const waves = await page.evaluate(() => (window as unknown as { __audioProbe: { periodicWaves: number } }).__audioProbe.periodicWaves)
    expect(waves).toBe(2)

    expect(errors).toEqual([])
  })

  test('gameplay: Shift 1 win & loss, Shifts 2-3 win, bouncing repairables ends LostBelowPar', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    // 1. Shift 1 Win
    expect(await triageLoop(page, 'win')).toBe('Won')
    await expect(page.getByTestId('end-status')).toContainText('✔ Shift complete')

    // 2. Shift 1 Loss (rubber-stamp dirty messages -> LostHarm)
    await page.getByTestId('btn-retry').click()
    await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    const endCard = page.getByTestId('end-card')
    for (let i = 0; i < 40; i++) {
      if (await endCard.isVisible()) break
      if ((await page.locator('[data-testid^="queue-card-"]').count()) > 0) {
        await page.keyboard.press('a')
      }
      await advance(page, 2000)
    }
    await expect(endCard).toHaveAttribute('data-status', 'LostHarm')

    // 3. Shift 2 Win
    await page.getByTestId('shift-tab-2').click()
    await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    expect(await triageLoop(page, 'win', 100)).toBe('Won')

    // 4. Shift 2 bouncing every repairable ends LostBelowPar
    await page.getByTestId('btn-retry').click()
    await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    expect(await triageLoop(page, 'bounceRepairables', 100)).toBe('LostBelowPar')
    await expect(page.getByTestId('end-status')).toContainText('✖ Shift failed')

    // 5. Shift 3 Win (check custom delimiter UI first)
    await page.getByTestId('shift-tab-3').click()
    await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    await expect(page.getByTestId('delimiter-field')).toHaveAttribute('data-odd', 'true')
    expect(await triageLoop(page, 'win', 120)).toBe('Won')

    expect(errors).toEqual([])
  })

  test('gameplay: Shift 4 tech debt, stutter, pause-only pipeline, and win', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })

    // Editable while paused
    await expect(page.getByTestId('pipeline-add-normalize')).toBeVisible()

    // Unpause -> pipeline locks after first tick; quick patches add +15 debt and >= 60 shows stutter
    await page.keyboard.press(' ')
    await advance(page, 200)
    await expect(page.getByTestId('pipeline-readonly-note')).toBeVisible()
    await expect(page.getByTestId('pipeline-add-normalize')).toHaveCount(0)

    let debt = 0
    for (let i = 0; i < 40 && debt < 60; i++) {
      const patch = page.locator('[data-testid^="patch-btn-"]').first()
      if (await patch.isVisible()) {
        await patch.click()
        const debtText = await page.getByTestId('stat-debt').innerText()
        const m = debtText.match(/(\d+)/)
        debt = m ? Number(m[1]) : debt
      } else {
        await page.keyboard.press('q')
      }
      await advance(page, 1600)
    }
    expect(debt).toBeGreaterThanOrEqual(60)
    await expect(page.getByTestId('stutter-badge')).toContainText('stutter')

    // Fresh Shift 4: build 4-rule pipeline while paused, deploy, resume, handle poison pills -> Win
    await page.getByTestId('shift-tab-1').click()
    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.getByTestId('pipeline-add-normalize').click()
    await page.getByTestId('pipeline-add-escape').click()
    await page.getByTestId('pipeline-add-win1252').click()
    await page.getByTestId('pipeline-add-route-aa').click()
    await page.getByTestId('pipeline-deploy').click()
    await expect(page.getByTestId('pipeline-dirty-toast')).toHaveCount(0)

    await page.keyboard.press(' ')
    const endCard = page.getByTestId('end-card')
    for (let i = 0; i < 120; i++) {
      if (await endCard.isVisible()) break
      const cards = page.locator('[data-testid^="queue-card-"]')
      if ((await cards.count()) > 0) {
        await page.keyboard.press('q')
      }
      await advance(page, 800)
    }
    await expect(endCard).toHaveAttribute('data-status', 'Won')
    await expect(page.getByTestId('stat-debt')).toContainText('0')
    expect(errors).toEqual([])
  })

  test('gameplay: Shift 5 wrong receipt vs right receipt unlocks Trim, pipeline wins', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    await page.getByTestId('shift-tab-5').click()
    await page.getByTestId('vendor-chat').waitFor({ state: 'visible' })

    // Locked Trim explains why
    const trimAdd = page.getByTestId('pipeline-add-trim')
    await expect(trimAdd).toBeDisabled()
    await expect(trimAdd).toHaveAttribute('title', /vendor/i)

    // Resume to trigger first chat & spawn fixture 5A at slot 1 (3000ms)
    await page.keyboard.press(' ')
    await advance(page, 3200)

    // Select fixture 5A (has SCHEMA_DRIFT_EXTRA_SEP)
    const cards = page.locator('[data-testid^="queue-card-"]')
    const cardCount = await cards.count()
    for (let i = 0; i < cardCount; i++) {
      await cards.nth(i).click()
      if (await page.getByTestId('xray-diag-SCHEMA_DRIFT_EXTRA_SEP').isVisible()) break
    }
    await expect(page.getByTestId('xray-diag-SCHEMA_DRIFT_EXTRA_SEP')).toBeVisible()

    // Send WRONG receipt (byte 0 -> MSH 'M')
    await page.locator('[data-testid="xray-surface"] [data-i="0"]').dispatchEvent('mousedown')
    await page.locator('[data-testid="xray-surface"] [data-i="0"]').dispatchEvent('mouseup')
    await page.getByTestId('btn-send-receipt').click()
    await expect(page.getByTestId('vendor-messages')).toContainText(/perfectly valid|exact separator/i)
    await expect(page.getByTestId('patch-btn-TrimExtraSeparator')).toBeDisabled()

    // Send RIGHT receipt using Select flagged bytes -> unlocks Trim!
    await page.getByTestId('btn-select-flagged').click()
    await page.getByTestId('btn-send-receipt').click()
    await expect(page.getByTestId('vendor-messages')).toContainText(/extra pipe|hotfix/i)
    await expect(page.getByTestId('patch-btn-TrimExtraSeparator')).toBeEnabled()

    // Pause, build Shift 5 pipeline, deploy, resume, finish
    await page.keyboard.press(' ')
    await page.getByTestId('pipeline-add-escape').click()
    await page.getByTestId('pipeline-add-trim').click()
    await page.getByTestId('pipeline-add-route-aa').click()
    await page.getByTestId('pipeline-add-route-q').click()
    await page.getByTestId('pipeline-deploy').click()
    await page.keyboard.press(' ')

    await advance(page, 70000)
    await expect(page.getByTestId('end-card')).toHaveAttribute('data-status', 'Won')
    expect(errors).toEqual([])
  })

  test('daily: identical across two contexts, share line copies via clipboard and fallback', async ({ browser, page }) => {
    const errors = watchErrors(page)

    const ctxA: BrowserContext = await browser.newContext()
    const ctxB: BrowserContext = await browser.newContext()
    const pageA = await ctxA.newPage()
    const pageB = await ctxB.newPage()

    await waitForEngine(pageA)
    await waitForEngine(pageB)
    await pageA.getByTestId('tab-daily').click()
    await pageB.getByTestId('tab-daily').click()
    await pageA.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    await pageB.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })

    const xrayA = await pageA.getByTestId('xray-surface').innerText()
    const xrayB = await pageB.getByTestId('xray-surface').innerText()
    expect(xrayA).toBe(xrayB)
    await ctxA.close()
    await ctxB.close()

    // Test clipboard copy and execCommand fallback on end card
    await page.clock.install()
    await waitForEngine(page)
    await page.getByTestId('tab-daily').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.getByTestId('pipeline-add-route-q').click()
    await page.getByTestId('pipeline-deploy').click()
    await page.keyboard.press(' ')
    await advance(page, 75000)

    await expect(page.getByTestId('end-card')).toBeVisible()
    await expect(page.getByTestId('end-share-line')).toContainText(/^Pipe ER \d{4}-\d{2}-\d{2} \|/)

    // 1. Modern clipboard API
    await page.evaluate(() => {
      ;(window as unknown as { __copied?: string }).__copied = ''
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (s: string) => {
            ;(window as unknown as { __copied?: string }).__copied = s
          },
        },
      })
    })
    await page.getByTestId('btn-copy-share').click()
    await expect(page.getByTestId('copy-status')).toContainText('✔ copied')
    const copied = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied)
    expect(copied).toContain('Pipe ER ')

    // 2. Fallback path when navigator.clipboard rejects
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => Promise.reject(new Error('denied')) },
      })
      document.execCommand = () => true
    })
    await page.getByTestId('btn-copy-share').click()
    await expect(page.getByTestId('copy-status')).toContainText('✔ copied')
    expect(errors).toEqual([])
  })

  test('sandbox: fixture 3A shows NON_STANDARD_DELIMITER, ~1 MB paste does not freeze or throw', async ({ page }) => {
    const errors = watchErrors(page)
    await waitForEngine(page)

    await page.getByTestId('tab-sandbox').click()
    const input = page.getByTestId('sandbox-input')
    await input.fill(FIXTURE_3A)
    await expect(page.getByTestId('xray-diag-NON_STANDARD_DELIMITER')).toBeVisible()
    await expect(page.getByTestId('xray-inspector')).toContainText('MSG3001')

    // Large ~1 MB paste
    const largePayload =
      'MSH|^~\\&|BIG|PIPE_ER|CORE|HOSP|20261212000000||ORU^R01|BIG1|P|2.5.1\n' +
      'OBX|1|TX|NOTES||'.concat('A'.repeat(1024 * 1024), '||||||F\n')

    const t0 = Date.now()
    await input.fill(largePayload)
    await expect(page.getByTestId('xray-inspector')).toContainText('BIG1', { timeout: 10_000 })
    const elapsedMs = Date.now() - t0
    expect(elapsedMs).toBeLessThan(8_000)
    await expect(page.getByTestId('xray-truncated-note')).toBeVisible()
    await expect(page.getByTestId('sandbox-error')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('prefers-reduced-motion disables pulse, transition, and floor shake/bob', async ({ page }) => {
    const errors = watchErrors(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      let nonZeroTranslates = 0
      const origTranslate = CanvasRenderingContext2D.prototype.translate
      CanvasRenderingContext2D.prototype.translate = function (x: number, y: number) {
        if (x !== 0 || y !== 0) nonZeroTranslates++
        return origTranslate.call(this, x, y)
      }
      ;(window as unknown as { __nonZeroTranslates: () => number }).__nonZeroTranslates = () => nonZeroTranslates
    })

    await waitForEngine(page)
    const styles = await page.evaluate(() => {
      const aa = document.querySelector('[data-testid="btn-aa"]')!
      const sla = document.querySelector('.sla > i')!
      return {
        aaAnim: getComputedStyle(aa).animationName,
        slaTransition: getComputedStyle(sla).transitionProperty,
      }
    })
    expect(styles.aaAnim).toBe('none')
    expect(styles.slaTransition).toBe('none')

    // Trigger WrongChart harm on Shift 2 (fixture 2A has UNESCAPED_FIELD_SEP -> AA sends wrong chart)
    await page.getByTestId('shift-tab-2').click()
    await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    await page.keyboard.press('a')
    await expect(page.getByTestId('floor-live')).toContainText(/wrong chart/i)
    const toastAnim = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="last-action-toast"]')!).animationName)
    expect(toastAnim).toBe('none')
    await page.waitForTimeout(300)
    const translates = await page.evaluate(() => (window as unknown as { __nonZeroTranslates: () => number }).__nonZeroTranslates())
    expect(translates).toBe(0)
    expect(errors).toEqual([])
  })

  test('legal notice and synthetic data notice present', async ({ page }) => {
    const errors = watchErrors(page)
    await waitForEngine(page)
    await expect(page.getByTestId('hl7-notice')).toContainText('HL7®')
    await expect(page.getByTestId('hl7-notice')).toContainText('not affiliated with or endorsed by HL7')
    await expect(page.getByTestId('hl7-notice')).toContainText('Synthetic data only')
    expect(errors).toEqual([])
  })

  test('Stage 1: onboarding dismiss persists, ? Help modal pauses & suppresses hotkeys, and works in Sandbox', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    await expect(page.getByTestId('onboarding-tip')).toBeVisible()
    await page.getByTestId('onboarding-dismiss').click()
    await expect(page.getByTestId('onboarding-tip')).toHaveCount(0)

    await page.reload()
    await page.getByTestId('stat-clock').waitFor({ state: 'visible' })
    await expect(page.getByTestId('onboarding-tip')).toHaveCount(0)

    // Advance clock slightly while running, then open Help with '?'
    await advance(page, 600)
    const clockBeforeHelp = await page.getByTestId('stat-clock').innerText()
    const firstCardCountBefore = await page.locator('[data-testid^="queue-card-"]').count()

    await page.keyboard.press('?')
    await expect(page.getByTestId('help-modal')).toBeVisible()
    await expect(page.getByTestId('btn-pause')).toContainText('Resume')
    await expect(page.getByTestId('btn-pause')).toBeDisabled()

    // Pressing 'a', 'e', 'q', or ' ' while Help is open must NOT stamp or unpause, and clock stays paused
    await page.keyboard.press('a')
    await page.keyboard.press('e')
    await page.keyboard.press('q')
    await page.keyboard.press(' ')
    await advance(page, 1000)
    expect(await page.getByTestId('stat-clock').innerText()).toBe(clockBeforeHelp)
    expect(await page.locator('[data-testid^="queue-card-"]').count()).toBe(firstCardCountBefore)

    // Clicking '?' again toggles closed and resumes clock
    await page.keyboard.press('?')
    await expect(page.getByTestId('help-modal')).toHaveCount(0)
    await expect(page.getByTestId('btn-pause')).toContainText('Pause')
    await advance(page, 1200)
    expect(await page.getByTestId('stat-clock').innerText()).not.toBe(clockBeforeHelp)

    // Opening Help via '?' then closing via Escape or backdrop also restores running state
    await page.keyboard.press('?')
    await expect(page.getByTestId('help-modal')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('help-modal')).toHaveCount(0)
    await expect(page.getByTestId('btn-pause')).toContainText('Pause')

    // Opening Help on an already-paused shift (Shift 4 initial pause) preserves paused state on close
    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.keyboard.press('?')
    await expect(page.getByTestId('help-modal')).toBeVisible()
    await page.getByTestId('help-backdrop').click({ position: { x: 8, y: 8 } })
    await expect(page.getByTestId('help-modal')).toHaveCount(0)
    await expect(page.getByTestId('btn-pause')).toContainText('Resume')

    // Button works in Sandbox
    await page.getByTestId('tab-sandbox').click()
    await page.getByTestId('btn-help').click()
    await expect(page.getByTestId('help-modal')).toBeVisible()
    await page.getByTestId('btn-help-close').click()
    await expect(page.getByTestId('help-modal')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('Stage 1: progress persistence tracks wins/harm/daily streak without crediting losses', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    // 1. Losing Shift 1 must not award shift-badge-1
    const endCard = page.getByTestId('end-card')
    for (let i = 0; i < 40; i++) {
      if (await endCard.isVisible()) break
      if ((await page.locator('[data-testid^="queue-card-"]').count()) > 0) await page.keyboard.press('a')
      await advance(page, 2000)
    }
    await expect(endCard).toHaveAttribute('data-status', 'LostHarm')
    await expect(page.getByTestId('shift-badge-1')).toHaveCount(0)

    // 2. Winning Shift 1 saves progress, displays end-mastery & ★ badge across reload
    await page.getByTestId('btn-retry').click()
    await page.locator('[data-testid^="queue-card-"]').first().waitFor({ state: 'visible' })
    expect(await triageLoop(page, 'win', 80)).toBe('Won')
    await expect(page.getByTestId('end-mastery')).toBeVisible()
    await expect(page.getByTestId('end-mastery')).toContainText('Zero-harm mastery')
    await expect(page.getByTestId('shift-badge-1')).toContainText('★')

    const stored = await page.evaluate(() => localStorage.getItem('pipe-er.progress.v1'))
    expect(stored).toBeTruthy()
    const parsed = JSON.parse(stored!) as { shifts: Record<string, { cleared: boolean; zeroHarm: boolean }> }
    expect(parsed.shifts['1']?.cleared).toBe(true)
    expect(parsed.shifts['1']?.zeroHarm).toBe(true)

    // 3. Winning Shift 4 with 1 deliberate harm still clears par and shows ✓ (not ★)
    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.getByTestId('pipeline-add-normalize').click()
    await page.getByTestId('pipeline-add-escape').click()
    await page.getByTestId('pipeline-add-win1252').click()
    await page.getByTestId('pipeline-add-route-aa').click()
    await page.getByTestId('pipeline-deploy').click()
    await page.keyboard.press(' ')
    let causedHarm = false
    for (let i = 0; i < 120; i++) {
      if (await endCard.isVisible()) break
      const cards = page.locator('[data-testid^="queue-card-"]')
      if ((await cards.count()) > 0) {
        if (!causedHarm) {
          causedHarm = true
          await page.keyboard.press('a')
        } else {
          await page.keyboard.press('q')
        }
      }
      await advance(page, 800)
    }
    await expect(endCard).toHaveAttribute('data-status', 'Won')
    await expect(page.getByTestId('shift-badge-4')).toHaveText('✓')

    // 4. Winning Daily records daily-streak (·1d)
    await page.getByTestId('tab-daily').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.keyboard.press(' ')
    expect(await triageLoop(page, 'win', 160)).toBe('Won')
    await expect(page.getByTestId('daily-streak')).toContainText('·1d')

    await page.reload()
    await page.getByTestId('stat-clock').waitFor({ state: 'visible' })
    await expect(page.getByTestId('shift-badge-1')).toContainText('★')
    await expect(page.getByTestId('shift-badge-4')).toHaveText('✓')
    await expect(page.getByTestId('daily-streak')).toContainText('·1d')
    await expect(page.getByTestId('onboarding-tip')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('Stage 1: Shift 4 deployed pipeline increments pipeline-auto-count as messages resolve', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.getByTestId('pipeline-add-normalize').click()
    await page.getByTestId('pipeline-add-escape').click()
    await page.getByTestId('pipeline-add-win1252').click()
    await page.getByTestId('pipeline-add-route-aa').click()
    await page.getByTestId('pipeline-deploy').click()
    await page.keyboard.press(' ')

    await advance(page, 6000)
    await expect(page.getByTestId('pipeline-auto-count')).toContainText(/⚡ \d+ auto/)
    expect(errors).toEqual([])
  })

  test('Stage 1: narrow viewport interactive teaser & desktop link copy', async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width: 900, height: 720 })
    await waitForEngine(page)

    await expect(page.getByTestId('viewport-notice')).toBeVisible()
    await expect(page.getByTestId('narrow-teaser')).toHaveCount(0)
    await expect(page.getByTestId('btn-pause')).toContainText('Pause')

    await page.getByTestId('btn-mobile-demo').click()
    await expect(page.getByTestId('narrow-teaser')).toBeVisible()
    // Background shift pauses while the narrow teaser is open
    await expect(page.getByTestId('btn-pause')).toContainText('Resume')

    // Tap the flagged .sev3 stray pipe in OBX-5 and check X-Ray diagnostic ribbon updates
    const flaggedByte = page.locator('[data-testid="teaser-bytes"] .sev3').first()
    await expect(flaggedByte).toBeVisible()
    await flaggedByte.click()
    await expect(page.getByTestId('teaser-ribbon')).toContainText('OBX-')
    await expect(page.getByTestId('teaser-ribbon')).toContainText(/pipe|delimiter|unescaped/i)

    await page.getByTestId('teaser-aa').click()
    await expect(page.getByTestId('teaser-result')).toContainText('Wrong Chart')

    await page.getByTestId('teaser-ae').click()
    await expect(page.getByTestId('teaser-result')).toContainText('Nice catch!')

    await page.getByTestId('btn-mobile-demo').click()
    await expect(page.getByTestId('narrow-teaser')).toHaveCount(0)
    await expect(page.getByTestId('btn-pause')).toContainText('Pause')

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => undefined },
      })
    })
    await page.getByTestId('btn-copy-desktop-link').click()
    await expect(page.getByTestId('btn-copy-desktop-link')).toContainText('Copied')
    expect(errors).toEqual([])
  })

  test('Stage 2: Endless mode escalates Wave 1 to Wave 2, AR DLQ emits MSA|AR, and Pareto persists', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    await page.getByTestId('tab-endless').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await expect(page.getByTestId('stat-wave')).toHaveText(/1/)

    // Endless unlocks 5 rule slots: deploy all 4 transforms + Route(Clean -> AA)
    await page.getByTestId('pipeline-add-normalize').click()
    await page.getByTestId('pipeline-add-escape').click()
    await page.getByTestId('pipeline-add-win1252').click()
    await page.getByTestId('pipeline-add-trim').click()
    await page.getByTestId('pipeline-add-route-aa').click()
    await page.getByTestId('pipeline-deploy').click()
    await page.keyboard.press(' ')

    let sawArAck = false
    for (let i = 0; i < 80; i++) {
      if ((await page.getByTestId('stat-wave').innerText()).includes('2')) break
      const cards = page.locator('[data-testid^="queue-card-"]')
      if ((await cards.count()) > 0) {
        await page.keyboard.press('d')
        if (!sawArAck) {
          const ack = await page.getByTestId('last-action-ack').innerText()
          if (ack.includes('MSA|AR|')) sawArAck = true
        }
      }
      await advance(page, 800)
    }

    expect(sawArAck).toBe(true)
    await expect(page.getByTestId('stat-dlq')).toBeVisible()
    await expect(page.getByTestId('stat-wave')).toContainText('2')
    await expect(page.getByTestId('floor-live')).toContainText(/Wave 1 cleared/i)

    // Intentionally cause buffer overflow by pausing, clearing pipeline? Simpler: idle until LostBufferOverflow
    for (let i = 0; i < 120; i++) {
      if (await page.getByTestId('end-card').isVisible()) break
      await advance(page, 1000)
    }
    await expect(page.getByTestId('end-card')).toHaveAttribute('data-status', 'LostBufferOverflow')
    await expect(page.getByTestId('end-status')).toContainText('1 wave cleared')
    await expect(page.getByTestId('end-pareto')).toBeVisible()
    await expect(page.getByTestId('end-pareto')).toContainText('Waves cleared')

    await page.reload()
    await page.getByTestId('stat-clock').waitFor({ state: 'visible' })
    await expect(page.getByTestId('endless-best')).toContainText('·W1')
    expect(errors).toEqual([])
  })

  test('Stage 2: Refactor pays down tech debt while paused; #daily hash & emoji share card copy cleanly', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    // 1. Shift 4 slot 0 (Fixture 4A) quick patch (+15 debt), pause, Refactor -> debt 0
    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.keyboard.press(' ') // start running
    await advance(page, 200)
    await page.getByTestId('patch-btn-TranscodeWin1252ToAscii').click()
    await expect(page.getByTestId('stat-debt')).toContainText('15')
    await page.keyboard.press(' ') // pause to enable Refactor
    await page.getByTestId('btn-refactor').click()
    await expect(page.getByTestId('stat-debt')).toContainText('0')

    // 2. #daily=2026-12-12 hash deep-link & emoji share card vs plain summary
    await page.goto('./#daily=2026-12-12')
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await expect(page.getByTestId('tab-daily')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('shift-banner')).toContainText(/ER Admissions|Core Lab|Pathology & Wards/)
    await page.keyboard.press(' ')
    expect(await triageLoop(page, 'win', 160)).toBe('Won')

    await expect(page.getByTestId('end-emoji-preview')).toBeVisible()
    await expect(page.getByTestId('end-emoji-preview')).toContainText('Pipe ER 2026-12-12')
    await expect(page.getByTestId('end-emoji-preview')).toContainText('🟩')

    await page.evaluate(() => {
      ;(window as unknown as { __copiedTexts: string[] }).__copiedTexts = []
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (s: string) => {
            ;(window as unknown as { __copiedTexts: string[] }).__copiedTexts.push(s)
          },
        },
      })
    })
    await page.getByTestId('btn-copy-emoji').click()
    await expect(page.getByTestId('copy-emoji-status')).toContainText('✔ emoji copied')
    await page.getByTestId('btn-copy-plain').click()
    await expect(page.getByTestId('copy-plain-status')).toContainText('✔ plain copied')
    await page.getByTestId('btn-copy-share').click()
    await expect(page.getByTestId('copy-status')).toContainText('✔ copied')

    const copiedTexts = await page.evaluate(() => (window as unknown as { __copiedTexts: string[] }).__copiedTexts)
    expect(copiedTexts[0]).toContain('Pipe ER 2026-12-12')
    expect(copiedTexts[0]).toContain('#daily=2026-12-12')
    expect(copiedTexts[1]).toContain('[AA]')
    expect(copiedTexts[2]).toMatch(/^Pipe ER 2026-12-12 \| 0 Harm \| /)

    // Clicking top-bar Daily tab clears #daily=2026-12-12 and switches to today's local date
    await page.getByTestId('tab-daily').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    expect(await page.evaluate(() => window.location.hash)).toBe('')
    expect(errors).toEqual([])
  })

  test('Stage 3: Sandbox PHI scrubber, pipeline diff, and extended MRG/ERR X-Ray labels', async ({ page }) => {
    const errors = watchErrors(page)
    await waitForEngine(page)

    await page.getByTestId('tab-sandbox').click()
    const input = page.getByTestId('sandbox-input')
    const sample =
      'MSH|^~\\&|ADT|PIPE_ER|ENGINE|HOSP|20261212020000||ADT^A40|MRG1|P|2.5.1\n' +
      'PID|1||99887766^^^REALHOSP^MR~987654321^^^SSA^SS&CLINIC||DOE^JANE||19741129|F|||742 REAL ST^^REALCITY^CA^94107||415-892-1122|||||ACCT-9911|987-65-4321\n' +
      'MRG|776655^^^REALHOSP^MR||OLDACCT1||||OLDNAME^JANE\n' +
      'ERR|PID^1^3|PID^1^3|207|E|||BAD MRN|Patient identifier invalid\n'
    await input.fill(sample)
    await expect(page.getByTestId('xray-inspector')).toContainText('MRG1')

    // Verify extended MRG segment & ERR field labels in X-Ray hover (MLLP adds +1 byte at offset 0)
    const mrgSegOffset = sample.indexOf('MRG|') + 1
    const mrg3Offset = sample.indexOf('OLDACCT1') + 1
    const errOffset = sample.indexOf('Patient identifier invalid') + 1
    await page.locator(`[data-testid="xray-surface"] [data-i="${mrgSegOffset}"]`).hover()
    await expect(page.getByTestId('xray-ribbon')).toContainText(/MRG: Patient Merge Info/)
    await page.locator(`[data-testid="xray-surface"] [data-i="${mrg3Offset}"]`).hover()
    await expect(page.getByTestId('xray-ribbon')).toContainText(/MRG-3: Prior Account ID/)
    await page.locator(`[data-testid="xray-surface"] [data-i="${errOffset}"]`).hover()
    await expect(page.getByTestId('xray-ribbon')).toContainText(/ERR-8: Human Error Message/)

    // Scrub PHI in 1 click
    await page.getByTestId('sandbox-scrub-phi').click()
    await expect(page.getByTestId('sandbox-scrub-status')).toContainText('pseudonymized locally')
    const scrubbed = await input.inputValue()
    for (const rawSecret of ['99887766', '987654321', 'REALHOSP', 'CLINIC', 'DOE', 'JANE', '19741129', '742 REAL ST', '415-892-1122', 'ACCT-9911', '987-65-4321', 'OLDACCT1', 'OLDNAME']) {
      expect(scrubbed).not.toContain(rawSecret)
    }
    expect(scrubbed).toContain('SYN-')
    expect(scrubbed).toContain('555-01')
    expect(scrubbed).toContain('000-00-')

    // Test Pipeline & Diff on Fixture 3A
    await page.getByTestId('sandbox-sample-1').click()
    await expect(page.getByTestId('xray-diag-NON_STANDARD_DELIMITER')).toBeVisible()
    await page.getByTestId('btn-toggle-sandbox-diff').click()
    await expect(page.getByTestId('sandbox-diff-summary')).toContainText('→ 0 finding(s)')
    await expect(page.getByTestId('sandbox-diff')).toContainText('- MSH#')
    await expect(page.getByTestId('sandbox-diff')).toContainText('+ MSH|')
    await page.getByTestId('sandbox-load-fixed').click()
    await expect(page.getByTestId('xray-verdict')).toContainText('clean')
    expect(errors).toEqual([])
  })

  test('Stage 3: #puzzle=v1. custom puzzle composer round-trip, auto-PHI scrub, playback & error handling', async ({ page }) => {
    const errors = watchErrors(page)
    await waitForEngine(page)

    await page.getByTestId('tab-sandbox').click()
    await page.getByTestId('sandbox-input').fill(
      'MSH|^~\\&|LAB|PIPE_ER|ENG|HOSP|20261212020000||ADT^A01|PZ1|P|2.5.1\n' +
        'PID|1||SENSITIVE-999^^^FAC^MR||TESTPERSON^ALICE||19800202|F\n' +
        'PV1|1|E|ER^01^A\n',
    )
    await page.getByTestId('btn-toggle-puzzle-composer').click()
    await expect(page.getByTestId('puzzle-autoscrub')).toBeChecked()

    await page.getByTestId('puzzle-title').fill('Night Lab Case')
    await page.getByTestId('puzzle-exp').selectOption('AA')
    await page.getByTestId('puzzle-note').fill('Verify MRN')
    await page.getByTestId('puzzle-add-msg').click()
    await expect(page.getByTestId('puzzle-length-meter')).toContainText('/ 1800 chars')

    await page.evaluate(() => {
      ;(window as unknown as { __copiedUrl?: string }).__copiedUrl = ''
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (s: string) => {
            ;(window as unknown as { __copiedUrl?: string }).__copiedUrl = s
          },
        },
      })
    })
    await page.getByTestId('btn-copy-puzzle').click()
    await expect(page.getByTestId('puzzle-copy-status')).toContainText('Link copied')
    const copiedUrl = await page.evaluate(() => (window as unknown as { __copiedUrl?: string }).__copiedUrl ?? '')
    expect(copiedUrl).toContain('#puzzle=v1.')

    // Fresh navigation to the shared #puzzle=v1. URL
    await page.goto(copiedUrl)
    await page.getByTestId('puzzle-banner').waitFor({ state: 'visible' })
    await expect(page.getByTestId('puzzle-banner')).toContainText('Night Lab Case')
    await expect(page.getByTestId('puzzle-banner')).toContainText('Verify MRN')

    const surfaceText = await page.getByTestId('xray-surface').innerText()
    expect(surfaceText).toContain('SYN-')
    expect(surfaceText).not.toContain('SENSITIVE-999')
    expect(surfaceText).not.toContain('TESTPERSON')

    await page.keyboard.press('a')
    await expect(page.getByTestId('custom-puzzle-end')).toBeVisible()
    await expect(page.getByTestId('custom-puzzle-score')).toContainText('Score 1/1')

    // Malformed #puzzle= link displays friendly error panel instead of crashing
    await page.goto('./#puzzle=v1.not-valid-base64!!!')
    await expect(page.getByTestId('puzzle-error')).toBeVisible()
    expect(errors).toEqual([])
  })

  test('Visual upgrade: 192x128 DPR-locked CRT diorama, stamp slam, triage streak & hybrid pipeline conduit', async ({ page }) => {
    const errors = watchErrors(page)
    await page.clock.install()
    await waitForEngine(page)

    const canvas = page.getByTestId('hospital-canvas')
    await expect(canvas).toHaveAttribute('data-logical-size', '192x128')
    const box = await canvas.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width / box!.height).toBeCloseTo(192 / 128, 2)

    // Clear 2 messages cleanly in Shift 1 to trigger stamp seal, overlay stamp slam, and streak badge
    await page.getByTestId('btn-aa').waitFor({ state: 'visible' })
    const actOnce = async () => {
      const verdict = await page.getByTestId('xray-verdict').innerText()
      if (verdict.includes('clean')) await page.keyboard.press('a')
      else await page.keyboard.press('q')
    }
    await actOnce()
    await expect(page.getByTestId('stamp-seal')).toBeVisible()
    await expect(page.getByTestId('xray-stamp')).toBeVisible()
    for (let i = 0; i < 12; i++) {
      if ((await page.locator('[data-testid^="queue-card-"]').count()) > 0) break
      await advance(page, 1000)
    }
    await actOnce()
    await expect(page.getByTestId('triage-streak')).toContainText('⚡ ×2 STREAK')

    // Switch to Shift 4 and verify live pipeline-flow conduit nodes & SVG backplane
    await page.getByTestId('shift-tab-4').click()
    await page.getByTestId('pipeline-builder').waitFor({ state: 'visible' })
    await page.getByTestId('pipeline-add-normalize').click()
    await page.getByTestId('pipeline-add-route-aa').click()
    await expect(page.getByTestId('pipeline-flow')).toContainText('MLLP')
    await expect(page.getByTestId('pipeline-flow')).toContainText('MSH')
    await expect(page.getByTestId('pipeline-flow')).toContainText('→ AA')

    expect(errors).toEqual([])
  })
})
