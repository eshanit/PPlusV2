// Records the click-through video for monitoring_script_3.md: drives the app in
// Chrome at tablet size and writes an MP4 per part, the whole walkthrough joined
// up, and a list of when each scene starts, for a voice-over to be added afterwards.
//
// Run from monitoring/, with `pnpm dev` running:
//   pnpm dlx tsx scripts/record-walkthrough.ts            (every part, about 30 minutes)
//   pnpm dlx tsx scripts/record-walkthrough.ts --part=5   (one part)
//   pnpm dlx tsx scripts/record-walkthrough.ts --check    (no pauses or video, a screenshot per scene)
//
// Each run resets the demo data before and after (seed-showcase-couchdb.ts, SHOWCASE_RESET=1).
import { execSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { addDays, format } from 'date-fns'
import { chromium, type Locator, type Page } from 'playwright'
import ffmpegPath from 'ffmpeg-static'

const APP_URL = process.env.APP_URL ?? 'http://localhost:3005' // devServer.port in nuxt.config.ts
const OUT_DIR = 'recordings'
const VIEWPORT = { width: 1280, height: 800 }
const SCALE = 1.5
const FPS = 25

export const CHECK = process.argv.includes('--check')
const ONLY = process.argv.find(arg => arg.startsWith('--part='))?.split('=')[1]

export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// ── Visible cursor ──────────────────────────────────────────────────────────
// Automated browsers draw no pointer, so the page gets one, with a ripple on tap.
// The Nuxt devtools badge is hidden too, as it only exists in development.
export const CURSOR_SCRIPT = `
window.addEventListener('DOMContentLoaded', () => {
  const style = document.createElement('style')
  style.textContent = \`
    nuxt-devtools-frame, #nuxt-devtools-container, .nuxt-devtools-frame { display: none !important; }
    #demo-cursor { position: fixed; left: 0; top: 0; width: 26px; height: 26px; z-index: 2147483647; pointer-events: none;
      transform: translate(-100px, -100px); filter: drop-shadow(0 1px 2px rgba(0,0,0,.45)); }
    .demo-ripple { position: fixed; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; z-index: 2147483646;
      pointer-events: none; background: rgba(234,88,12,.35); border: 2px solid rgba(234,88,12,.9); animation: demo-ripple .55s ease-out forwards; }
    @keyframes demo-ripple { from { transform: scale(.35); opacity: 1 } to { transform: scale(1.25); opacity: 0 } }
  \`
  document.documentElement.appendChild(style)
  const cursor = document.createElement('div')
  cursor.id = 'demo-cursor'
  cursor.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l16 11.5-7 1.2L9.2 22z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
  document.documentElement.appendChild(cursor)
  window.addEventListener('mousemove', e => { cursor.style.transform = 'translate(' + (e.clientX - 3) + 'px,' + (e.clientY - 2) + 'px)' }, true)
  window.addEventListener('mousedown', e => {
    const ripple = document.createElement('div')
    ripple.className = 'demo-ripple'
    ripple.style.left = e.clientX + 'px'
    ripple.style.top = e.clientY + 'px'
    document.documentElement.appendChild(ripple)
    setTimeout(() => ripple.remove(), 600)
  }, true)
})
`

// ── Screen recorder ─────────────────────────────────────────────────────────
// Chrome's screencast only sends a frame when the screen changes. The latest
// frame is written at a steady rate, by the clock, so video time is real time.
export async function startRecorder(page: Page, file: string, viewport = VIEWPORT, scale = SCALE): Promise<() => Promise<void>> {
  const ffmpeg: ChildProcess = spawn(ffmpegPath as unknown as string, [
    '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-vf', `scale=${viewport.width * scale}:${viewport.height * scale}:flags=lanczos`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    file,
  ], { stdio: ['pipe', 'ignore', 'ignore'] })

  const cdp = await page.context().newCDPSession(page)
  let latest: Buffer | null = null
  cdp.on('Page.screencastFrame', (frame) => {
    latest = Buffer.from(frame.data, 'base64')
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 92,
    maxWidth: viewport.width * scale,
    maxHeight: viewport.height * scale,
  })
  while (!latest) await sleep(20)

  const startedAt = Date.now()
  let written = 0
  const pump = () => {
    const due = Math.floor((Date.now() - startedAt) / 1000 * FPS)
    while (written < due && latest) {
      ffmpeg.stdin!.write(latest)
      written++
    }
  }
  const timer = setInterval(pump, 1000 / FPS)

  return async () => {
    clearInterval(timer)
    pump()
    await cdp.send('Page.stopScreencast')
    await new Promise<void>((resolve) => {
      ffmpeg.on('close', () => resolve())
      ffmpeg.stdin!.end()
    })
  }
}

// ── Director ────────────────────────────────────────────────────────────────
// Scene times are the script's, in seconds from the start of the video. Within
// a scene, at(n) waits until n seconds into it, to keep actions with the narration.
export class Director {
  private partStart = 0
  private base = 0
  private sceneStart = 0
  private cursor = { x: 640, y: 400 }
  private recording = false
  cues: string[] = []
  shot = 0

  constructor(private page: Page, private outDir = OUT_DIR) {}

  /** `base` is where this part starts in the script, in seconds. */
  begin(recording: boolean, base: number) {
    this.recording = recording
    this.base = base
    this.partStart = Date.now()
  }

  private get pausing() { return this.recording && !CHECK }

  async scene(name: string, from: number, to: number, run: () => Promise<void>) {
    if (this.pausing) await sleep(Math.max(0, this.partStart + (from - this.base) * 1000 - Date.now()))
    this.sceneStart = Date.now()
    if (this.recording) this.cues.push(`${clock((Date.now() - this.partStart) / 1000 + this.base)}  ${name}`)
    await run()
    const overrun = (Date.now() - this.partStart) / 1000 + this.base - to
    if (this.pausing && overrun > 0) console.warn(`  "${name}" ran ${overrun.toFixed(1)}s over`)
    if (this.pausing) await sleep(Math.max(0, this.partStart + (to - this.base) * 1000 - Date.now()))
    if (CHECK && this.recording) await this.page.screenshot({ path: `${this.outDir}/check-${String(++this.shot).padStart(2, '0')}.png` })
    if (this.recording) console.log(`  ${clock(from)} ${name}`)
  }

  async at(seconds: number) {
    if (this.pausing) await sleep(Math.max(0, this.sceneStart + seconds * 1000 - Date.now()))
  }

  async show(target: Locator) {
    await target.first().waitFor({ state: 'visible' })
    await target.first().evaluate((el: Element, behavior) =>
      el.scrollIntoView({ behavior: behavior as ScrollBehavior, block: 'center' }), this.pausing ? 'smooth' : 'auto')
    if (this.pausing) await sleep(800)
  }

  // Lists and drawers keep moving for a moment, so wait until the position holds.
  private async settledBox(target: Locator) {
    let box = await target.first().boundingBox()
    for (let tries = 0; tries < 40; tries++) {
      await sleep(120)
      const next = await target.first().boundingBox()
      if (box && next && box.x === next.x && box.y === next.y) return next
      box = next
    }
    throw new Error(`Nothing to point at: ${target}`)
  }

  async moveTo(target: Locator) {
    const box = await this.settledBox(target)
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const steps = this.pausing ? 28 : 1
    const from = { ...this.cursor }
    for (let step = 1; step <= steps; step++) {
      const t = step / steps
      const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
      await this.page.mouse.move(from.x + (x - from.x) * ease, from.y + (y - from.y) * ease)
      if (this.pausing) await sleep(16)
    }
    this.cursor = { x, y }
  }

  /** Scrolls to something and rests the cursor on it, without tapping. */
  async point(target: Locator) {
    await this.show(target)
    await this.moveTo(target)
  }

  async tap(target: Locator) {
    await this.point(target)
    if (this.pausing) await sleep(250)
    await this.page.mouse.down()
    await this.page.mouse.up()
    await sleep(this.pausing ? 500 : 150)
  }

  async type(target: Locator, text: string) {
    await this.tap(target)
    await target.first().pressSequentially(text, { delay: this.pausing ? 55 : 0 })
  }

  /** Date inputs open a native calendar on tap, so the value is set directly. */
  async setDate(target: Locator, value: string) {
    await this.point(target)
    await target.first().fill(value)
    if (this.pausing) await sleep(700)
  }
}

export function clock(seconds: number): string {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

const scoreRow = (page: Page, number: string) =>
  page.locator('article').filter({ has: page.getByText(number, { exact: true }) })
const scoreButton = (page: Page, number: string, label: string) =>
  page.getByRole('group', { name: `Score for ${number}`, exact: true }).locator('button').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) })
const planItem = (page: Page, number: string) =>
  page.locator('label').filter({ has: page.getByText(number, { exact: true }) })
const planCheck = (page: Page, number: string) =>
  planItem(page, number).locator('[role="checkbox"], input[type="checkbox"]')
const gridRow = (page: Page, number: string) =>
  page.locator('tr').filter({ has: page.getByText(number, { exact: true }) })
export const gapCard = (page: Page, text: string) =>
  page.locator('div.space-y-3.rounded-xl').filter({ hasText: text })
const syncLine = (page: Page) => page.locator('a[href="/sync"]').last()
const backButton = (page: Page) => page.getByRole('button', { name: 'Back', exact: true })

export async function goHome(page: Page, d: Director) {
  if (new URL(page.url()).pathname !== '/') await d.tap(page.getByRole('link', { name: /PenPlus NCD/ }))
  await page.getByRole('link', { name: /My Mentees/ }).waitFor()
}

// Goes straight to a mentee with the search box.
export async function openMentee(page: Page, d: Director, firstName: string) {
  await goHome(page, d)
  await d.tap(page.getByRole('link', { name: /My Mentees/ }))
  await d.type(page.getByPlaceholder('Search by name or facility'), firstName)
  await d.tap(page.getByRole('link', { name: new RegExp(firstName) }).first())
  await page.getByRole('button', { name: 'Start New Session' }).waitFor()
}

export async function openJourney(page: Page, d: Director, firstName: string, tool: RegExp) {
  await openMentee(page, d, firstName)
  await d.tap(page.getByRole('link', { name: tool }))
  await page.getByRole('button', { name: 'Competency grid' }).waitFor()
}

const openGrid = (page: Page, d: Director) => d.tap(page.getByRole('button', { name: 'Competency grid' }))

async function startSession(page: Page, d: Director, tool: RegExp) {
  await d.tap(page.getByRole('button', { name: 'Start New Session' }))
  await d.tap(page.getByRole('button', { name: tool }))
  await page.getByText('Choose the competencies evaluated').waitFor()
}

async function leaveWithoutSaving(page: Page, d: Director) {
  await d.tap(backButton(page))
  await d.tap(page.getByRole('button', { name: 'Discard' }))
}

// ── Parts ───────────────────────────────────────────────────────────────────
// Scene times are in seconds, from monitoring_script_3.md.
async function part1(page: Page, d: Director) {
  await d.scene('Introduction', 0, 40, async () => {
    await d.at(3)
    await d.point(page.getByRole('heading', { name: 'Who are you?' }))
  })

  await d.scene('Choosing who is using the device', 40, 80, async () => {
    await d.at(2)
    await d.point(page.locator('ul li').first())
    await d.at(8)
    await d.point(page.locator('ul li').filter({ hasText: 'Evaluator User' }))
    await d.at(14)
    await d.tap(page.locator('ul li').filter({ hasText: 'Evaluator User' }))
    await page.getByRole('link', { name: /My Mentees/ }).waitFor()
    await d.at(26)
    await d.point(page.getByTitle('Change identity'))
  })

  await d.scene('The home screen', 80, 170, async () => {
    await d.at(4)
    await d.point(page.getByRole('link', { name: /New Session/ }))
    await d.at(9)
    await d.point(page.getByRole('link', { name: /My Mentees/ }))
    await d.at(13)
    await d.point(page.getByRole('link', { name: /Follow up and resolve/ }))
    await d.at(24)
    await d.point(page.getByRole('heading', { name: 'Continue where you left off' }))
    await d.at(29)
    await d.point(page.getByRole('link', { name: 'Start next session' }).first())
    await d.at(36)
    await d.point(page.getByRole('heading', { name: /Competencies not yet evaluated/ }))
    await d.at(52)
    await d.tap(page.getByRole('button', { name: 'All evaluators' }))
    await d.at(66)
    await d.tap(page.getByRole('button', { name: 'Mine', exact: true }))
    await d.at(72)
    await d.point(page.getByRole('heading', { name: 'Recent sessions' }))
    await d.at(78)
    await d.point(syncLine(page))
  })

  await d.scene('Working offline and moving around', 170, 210, async () => {
    await d.at(22)
    await d.tap(page.getByRole('link', { name: /My Mentees/ }))
    await d.at(26)
    await d.point(backButton(page))
    await d.at(33)
    await d.tap(backButton(page))
    await page.getByRole('link', { name: /My Mentees/ }).waitFor()
  })
}

async function part2(page: Page, d: Director) {
  await d.scene('The mentee list', 210, 260, async () => {
    await d.at(1)
    await d.tap(page.getByRole('link', { name: /My Mentees/ }))
    await d.type(page.getByPlaceholder('Search by name or facility'), 'Tendai')
    await d.at(14)
    await d.point(page.getByRole('link', { name: /Tendai Moyo/ }))
    await d.at(26)
    await d.tap(page.getByRole('link', { name: /Tendai Moyo/ }))
  })

  await d.scene("The mentee's journeys", 260, 360, async () => {
    await page.getByRole('button', { name: 'Start New Session' }).waitFor()
    await d.at(12)
    await d.point(page.getByRole('link', { name: /Diabetes Mellitus/ }))
    await d.at(26)
    await d.point(page.getByRole('link', { name: /Hypertension/ }))
    await d.at(34)
    await d.point(page.getByRole('link', { name: /Diabetes Mellitus/ }).getByText(/session/).first())
    await d.at(42)
    await d.point(page.getByRole('link', { name: /Diabetes Mellitus/ }).getByText(/open gap/))
    await d.at(52)
    await d.point(page.getByText(/required items? not yet evaluated/).first())
    await d.at(62)
    await d.point(page.getByRole('button', { name: 'Start New Session' }))
  })
}

async function part3(page: Page, d: Director) {
  await d.scene('How competency is decided', 360, 450, async () => {
    await d.at(1)
    await d.tap(page.getByRole('link', { name: /Diabetes Mellitus/ }))
    await d.at(5)
    await openGrid(page, d)
    await d.at(10)
    await d.point(page.getByText(/of \d+ required items achieved/))
    await d.at(44)
    await d.point(page.locator('thead').first())
    await d.at(60)
    await d.point(gridRow(page, 'D23').getByText('Not yet'))
    await d.at(70)
    await d.point(gridRow(page, 'D24').getByText('Not yet'))
  })

  await d.scene('Basic and Fully Competent', 450, 520, async () => {
    await openJourney(page, d, 'Farai', /Heart Diseases/)
    await d.at(20)
    await d.point(page.getByText(/Every item, including advanced/))
    await d.at(26)
    await openGrid(page, d)
    await d.point(gridRow(page, 'C14'))
    await d.at(46)
    await d.point(page.getByText(/of \d+ required items achieved/))
  })

  await d.scene('A completed journey closes', 520, 600, async () => {
    await openMentee(page, d, 'Rudo')
    await d.at(14)
    await d.point(page.getByRole('link', { name: /Severe Hypertension/ }).getByText(/Competent/))
    await d.at(20)
    await d.point(page.getByRole('link', { name: /Chronic Kidney/ }).getByText(/Competent/))
    await d.at(32)
    await d.tap(page.getByRole('button', { name: 'Start New Session' }))
    await d.at(36)
    await d.point(page.getByRole('button', { name: /Severe Hypertension/ }))
    await d.at(40)
    await d.tap(page.getByRole('button', { name: /Severe Hypertension/ }))
    await d.at(48)
    await d.point(page.getByRole('dialog').getByRole('textbox'))
    await d.at(68)
    await d.tap(page.getByRole('button', { name: 'Cancel' }))
  })
}

// A full visit with Tendai. The session is saved in part 5.
export async function part4(page: Page, d: Director) {
  await d.scene('Starting the session', 600, 660, async () => {
    await openMentee(page, d, 'Tendai')
    await d.at(14)
    await startSession(page, d, /Diabetes Mellitus/)
    await d.at(22)
    await d.point(page.getByText(/Open gaps from earlier sessions/))
    await d.at(28)
    await d.point(page.getByText('Annual kidney screening').first())
    await d.at(38)
    await d.point(page.locator('#session-date input'))
    await d.at(44)
    await d.tap(page.locator('#session-phase').getByRole('button', { name: 'Ongoing' }))
  })

  await d.scene('Choosing the competencies to evaluate', 660, 750, async () => {
    await d.at(2)
    await d.point(page.getByRole('heading', { name: 'Choose the competencies evaluated' }))
    await d.at(14)
    await d.point(page.getByText(/Achieved/).nth(3))
    await d.at(22)
    await d.point(page.getByText(/Achieved/).nth(12))
    await d.at(50)
    await d.tap(planCheck(page, 'D23'))
    await d.at(54)
    await d.tap(planCheck(page, 'D24'))
    await d.at(62)
    const counselling = page.locator('section').filter({ has: page.getByRole('heading', { name: /counselling/i }) }).last()
    await d.tap(counselling.getByRole('button', { name: 'Clear' }))
    await d.at(70)
    await d.tap(planCheck(page, 'DC1'))
    await d.tap(planCheck(page, 'DC2'))
    await d.at(80)
    await d.tap(page.getByRole('button', { name: /Continue to scoring/ }))
    await page.getByText('Score the selected competencies').waitFor()
  })

  await d.scene('The scoring key', 750, 840, async () => {
    await d.at(2)
    await d.point(page.getByRole('heading', { name: 'Score legend' }))
    const legendRow = (score: string) => page.locator('table tbody tr').filter({ hasText: new RegExp(`^\\s*${score}`) })
    await d.at(18)
    await d.point(legendRow('1'))
    await d.at(32)
    await d.point(legendRow('3'))
    await d.at(46)
    await d.point(legendRow('5'))
  })

  await d.scene('Scoring a competency', 840, 900, async () => {
    await d.at(2)
    await d.tap(scoreButton(page, 'D24', '4'))
    await d.at(9)
    await d.point(scoreRow(page, 'D24').getByRole('status').first())
    await d.at(22)
    await d.point(scoreRow(page, 'D24').getByText('Previous score:'))
    await d.at(36)
    await d.type(page.getByRole('textbox', { name: 'Notes for D24' }), 'Ordered urine protein and creatinine today')
  })

  await d.scene('N/A', 900, 940, async () => {
    await d.at(2)
    await d.tap(scoreButton(page, 'DC1', 'N/A'))
    await d.at(22)
    await d.tap(scoreButton(page, 'DC1', '5'))
    await d.at(30)
    await d.tap(scoreButton(page, 'DC2', '4'))
  })

  await d.scene("Reaching competency when an item can't be assessed", 940, 1050, async () => {
    await d.at(2)
    await d.point(scoreRow(page, 'D23'))
    await d.at(16)
    await d.tap(scoreRow(page, 'D23').getByRole('button', { name: /Can't be assessed here/ }))
    const reasons = page.getByRole('radiogroup')
    await reasons.waitFor()
    const reason = (name: RegExp) => reasons.getByRole('radio', { name })
    await d.at(26)
    await d.point(reason(/Medicine/i))
    await d.at(30)
    await d.point(reason(/test/i))
    await d.at(33)
    await d.point(reason(/Referral/i))
    await d.at(37)
    await d.point(reason(/Service not offered/i))
    await d.at(41)
    await d.point(reason(/Patient group/i))
    await d.at(45)
    await d.point(reason(/Other/i))
    await d.at(52)
    await d.tap(reason(/Referral/i))
    await d.at(56)
    await d.type(page.getByRole('textbox', { name: /Note on why D23/ }), 'No eye clinic in the district to refer to')
    await d.tap(page.getByRole('button', { name: 'Mark not assessable' }))
    await d.at(76)
    await d.point(scoreRow(page, 'D23').getByText(/Not assessable ·/))
    await d.at(88)
    await d.point(scoreRow(page, 'D23').getByRole('button', { name: 'Change reason' }))
    await d.at(96)
    await d.point(scoreRow(page, 'D23').getByRole('button', { name: 'Remove' }))
  })

  await d.scene('Rounds', 1050, 1080, async () => {
    await d.at(3)
    await d.point(page.getByRole('button', { name: 'Add round' }))
  })

  await d.scene('Logging a gap in the round', 1080, 1170, async () => {
    await d.at(2)
    await d.point(page.getByRole('heading', { name: /Gaps identified in/ }))
    await d.at(5)
    await d.tap(page.getByRole('button', { name: 'Log a gap' }))
    const drawer = page.getByRole('dialog')
    await d.type(drawer.getByPlaceholder('Describe the specific gap observed'), 'Does not explain the eye check to patients when no referral is possible')
    await d.tap(drawer.getByRole('button', { name: 'Communication' }))
    await d.tap(drawer.getByText('No — will cover later'))
    await d.type(drawer.getByPlaceholder(/next session/), 'Next visit')
    await d.tap(drawer.getByRole('combobox'))
    await d.tap(page.getByRole('option', { name: 'Ongoing Mentorship' }))
    await d.at(68)
    await d.tap(drawer.getByRole('button', { name: 'Log Gap' }))
    await d.at(74)
    await d.point(page.getByText('Does not explain the eye check').first())
  })
}

async function part5(page: Page, d: Director) {
  await d.scene('Reviewing before saving', 1170, 1240, async () => {
    await d.at(1)
    await d.tap(page.getByRole('button', { name: 'Review session' }))
    await page.getByText('Saving will mark this journey').waitFor()
    await d.at(14)
    await d.point(page.getByText('Saving will mark this journey'))
    await d.at(30)
    await d.point(page.getByText('Items scored'))
    await d.at(33)
    await d.point(page.getByText(/\d+ not assessable/).last())
    await d.at(37)
    await d.point(page.getByRole('heading', { name: 'Session summary' }))
    await d.at(43)
    await d.point(page.getByText('Does not explain the eye check').first())
    await d.at(52)
    await d.point(page.getByRole('button', { name: 'Back to edit' }))
    await d.at(60)
    await d.tap(page.getByRole('button', { name: 'Save Session' }))
    await page.getByRole('button', { name: 'Start New Session' }).waitFor()
  })

  await d.scene('The completed journey', 1240, 1320, async () => {
    await d.at(1)
    await d.tap(page.getByRole('link', { name: /Diabetes Mellitus/ }))
    await d.at(6)
    await d.point(page.getByText(/items? not assessable/).first())
    await d.at(22)
    await d.point(page.getByRole('heading', { name: /Not assessable here/ }))
    await d.at(28)
    await d.point(page.getByText('No eye clinic in the district to refer to').first())
    await d.at(38)
    await d.point(page.getByRole('button', { name: 'Clear' }))
    await d.at(50)
    await openGrid(page, d)
    await d.at(56)
    await d.point(page.getByRole('button', { name: /^D23, session \d+: not assessable/ }))
    await d.at(64)
    await d.point(gridRow(page, 'D23').getByText('Not assessable', { exact: true }))
  })

  await d.scene('Other examples', 1320, 1380, async () => {
    await openJourney(page, d, 'Rudo', /Chronic Kidney/)
    await d.point(page.getByRole('heading', { name: /Not assessable here/ }))
    await d.at(16)
    await openJourney(page, d, 'Nyasha', /Sickle Cell/)
    await d.point(page.getByRole('heading', { name: /Not assessable here/ }))
  })
}

async function part6(page: Page, d: Director) {
  await d.scene("Picking up a colleague's mentee", 1380, 1450, async () => {
    await goHome(page, d)
    await d.at(3)
    await d.tap(page.getByRole('button', { name: 'All evaluators' }))
    await d.at(8)
    await d.tap(page.getByRole('link', { name: /Nyasha Dube/ }).first())
    await d.at(16)
    await d.point(page.getByRole('heading', { name: 'Competency coverage' }))
    await d.at(26)
    await d.point(page.getByRole('heading', { name: /Not yet evaluated/ }))
    await d.at(36)
    await d.point(page.getByRole('heading', { name: /Not evaluated recently/ }))
  })

  await d.scene('Planning from coverage', 1450, 1530, async () => {
    await openMentee(page, d, 'Tatenda')
    await startSession(page, d, /Respiratory/)
    await d.at(20)
    await d.point(page.getByText('Not yet evaluated').first())
    await d.at(28)
    await d.point(page.getByText(/Not rated for/).first())
    await d.at(44)
    await d.tap(planCheck(page, 'R19'))
    await d.at(50)
    await d.tap(backButton(page))
    await d.at(58)
    await d.tap(page.getByRole('button', { name: 'Discard' }))
  })
}

async function part7(page: Page, d: Director) {
  await d.scene('Echocardiogram', 1530, 1575, async () => {
    await openJourney(page, d, 'Kudzai', /Echocardiogram/)
    await d.point(page.getByRole('heading', { name: 'Supervised echocardiograms' }))
    await d.at(16)
    await d.tap(backButton(page))
    await startSession(page, d, /Echocardiogram/)
    await d.tap(planCheck(page, 'E1'))
    await d.tap(page.getByRole('button', { name: /Continue to scoring/ }))
    await d.point(page.locator('#echo-activity-title'))
    await d.at(40)
    await leaveWithoutSaving(page, d)
  })

  await d.scene('Different competencies at each visit', 1575, 1605, async () => {
    await openJourney(page, d, 'Chipo', /Liver/)
    await openGrid(page, d)
    await d.point(page.locator('thead').first())
  })
}

async function part8(page: Page, d: Director) {
  const tab = (name: RegExp) => page.getByRole('tab', { name })
  const inhaler = 'Does not check inhaler technique at follow-up visits'
  const seizure = 'Seizure history does not include a witness account'

  await d.scene('The Gaps page', 1605, 1650, async () => {
    await goHome(page, d)
    await d.tap(page.getByRole('link', { name: /Follow up and resolve/ }))
    await d.at(10)
    await d.point(page.getByRole('button', { name: 'All evaluators' }))
    await d.at(14)
    await d.point(page.getByPlaceholder('Search mentee'))
    await d.at(17)
    await d.point(page.getByRole('combobox'))
    await d.at(21)
    await d.point(tab(/Open/))
    await d.at(24)
    await d.point(tab(/Being addressed/))
    await d.at(27)
    await d.point(tab(/Resolved/))
    await d.at(31)
    await d.point(page.getByText(/past the "address by" date/))
  })

  await d.scene('Adding a gap after a visit', 1650, 1700, async () => {
    await d.tap(page.getByRole('button', { name: 'Log a gap' }).first())
    await d.type(page.getByPlaceholder('Search mentee or tool'), 'Tatenda')
    await d.tap(page.getByRole('dialog').getByRole('button', { name: /Tatenda Sibanda/ }))
    const drawer = page.getByRole('dialog')
    await drawer.getByPlaceholder('Describe the specific gap observed').waitFor()
    await d.setDate(drawer.locator('input[type="date"]'), '2026-10-08')
    await d.type(drawer.getByPlaceholder('Describe the specific gap observed'), inhaler)
    await d.tap(drawer.getByRole('button', { name: 'Clinical Skills' }))
    await d.tap(drawer.getByRole('button', { name: 'Log Gap' }))
    await d.at(32)
    await d.point(gapCard(page, inhaler))
  })

  await d.scene('Updating a gap: being addressed', 1700, 1740, async () => {
    await d.tap(gapCard(page, inhaler).getByRole('button', { name: 'Update status' }))
    const modal = page.getByRole('dialog')
    await d.tap(modal.getByRole('radio', { name: /Being addressed/ }))
    await d.setDate(modal.locator('input[type="date"]'), format(addDays(new Date(), 14), 'yyyy-MM-dd'))
    await d.type(modal.locator('textarea'), 'Observe inhaler teaching at the next two clinics')
    await d.tap(modal.getByRole('button', { name: 'Save' }))
    await d.at(28)
    await d.tap(tab(/Being addressed/))
    await d.point(gapCard(page, inhaler))
  })

  await d.scene('Updating a gap: resolved, on an earlier date', 1740, 1790, async () => {
    await d.at(1)
    await d.point(gapCard(page, seizure).getByText('Overdue'))
    await d.at(8)
    const heading = await page.locator('section').filter({ hasText: 'Simbarashe Gumbo' }).first().innerText()
    const lastVisit = new Date(/last visit (\d+ \w+ \d{4})/.exec(heading)![1]!)
    await d.tap(gapCard(page, seizure).getByRole('button', { name: 'Update status' }))
    const modal = page.getByRole('dialog')
    await d.tap(modal.getByRole('radio', { name: /Resolved/ }))
    await d.setDate(modal.locator('input[type="date"]'), format(lastVisit, 'yyyy-MM-dd'))
    await d.type(modal.locator('textarea'), 'Now takes a witness account at every visit')
    await d.tap(modal.getByRole('button', { name: 'Save' }))
    await d.at(30)
    await d.tap(tab(/Resolved/))
    await d.tap(gapCard(page, seizure).getByRole('button', { name: /History/ }))
    await d.point(gapCard(page, seizure).locator('ol'))
  })

  await d.scene('Reopening a gap', 1790, 1815, async () => {
    await d.at(1)
    await d.tap(gapCard(page, seizure).getByRole('button', { name: /Reopen/ }))
    await d.at(6)
    await d.tap(page.getByRole('dialog').getByRole('radio', { name: /Reopen/ }))
    await d.at(16)
    await d.tap(page.getByRole('dialog').getByRole('button', { name: 'Cancel' }))
  })

  await d.scene('Close', 1815, 1835, async () => {
    await goHome(page, d)
    await d.at(4)
    await d.point(syncLine(page))
  })
}

const PARTS: Array<{ part: number, start: number, record: (page: Page, d: Director) => Promise<void> }> = [
  { part: 1, start: 0, record: part1 },
  { part: 2, start: 210, record: part2 },
  { part: 3, start: 360, record: part3 },
  { part: 4, start: 600, record: part4 },
  { part: 5, start: 1170, record: part5 },
  { part: 6, start: 1380, record: part6 },
  { part: 7, start: 1530, record: part7 },
  { part: 8, start: 1605, record: part8 },
]

// ── Run ─────────────────────────────────────────────────────────────────────
function resetDemoData() {
  execSync('pnpm dlx tsx scripts/seed-showcase-couchdb.ts', {
    env: { ...process.env, SHOWCASE_RESET: '1' },
    stdio: 'ignore',
  })
}

function joinParts(files: string[]) {
  writeFileSync(`${OUT_DIR}/parts.txt`, files.map(file => `file '${file.replace(`${OUT_DIR}/`, '')}'`).join('\n'))
  execSync(`"${ffmpegPath}" -y -f concat -safe 0 -i ${OUT_DIR}/parts.txt -c copy -movflags +faststart ${OUT_DIR}/full-walkthrough.mp4`, { stdio: 'ignore' })
  rmSync(`${OUT_DIR}/parts.txt`)
}

async function main() {
  const selected = ONLY ? PARTS.filter(entry => entry.part === Number(ONLY)) : PARTS
  if (!selected.length) throw new Error(`There is no part ${ONLY}.`)
  mkdirSync(OUT_DIR, { recursive: true })

  console.log('Resetting the demo data')
  resetDemoData()

  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE })
  await context.addInitScript(CURSOR_SCRIPT)
  const page = await context.newPage()
  page.setDefaultTimeout(30000)

  await page.goto(`${APP_URL}/setup`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  const evaluator = page.locator('ul li').filter({ hasText: 'Evaluator User' })
  await evaluator.waitFor({ timeout: 120000 })
  // Let the first sync finish, so the home screen is complete when it appears.
  await sleep(8000)

  const d = new Director(page)
  if (selected[0]!.part !== 1) {
    await evaluator.click()
    await page.getByText('Up to date').waitFor({ timeout: 60000 })
  }
  // Part 5 saves the visit recorded in part 4, so it needs that visit first.
  if (ONLY === '5') {
    d.begin(false, 600)
    await part4(page, d)
  }

  const files: string[] = []
  try {
    for (const { part, start, record } of selected) {
      console.log(`Part ${part}`)
      const file = `${OUT_DIR}/part-${part}.mp4`
      const stop = CHECK ? null : await startRecorder(page, file)
      d.begin(true, start)
      try {
        await record(page, d)
      } finally {
        await stop?.()
      }
      files.push(file)
    }
  } catch (error) {
    await page.screenshot({ path: `${OUT_DIR}/failed.png` })
    throw error
  } finally {
    await browser.close()
    resetDemoData()
  }

  writeFileSync(`${OUT_DIR}/cues${ONLY ? `-part-${ONLY}` : ''}.txt`, `${d.cues.join('\n')}\n`)
  if (!CHECK && !ONLY) joinParts(files)
  console.log(CHECK ? `Screenshots in ${OUT_DIR}/` : `Saved in ${OUT_DIR}/`)
}

// Run only when called directly, so record-reporting.ts can reuse the pieces above.
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
