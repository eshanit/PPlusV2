// Records the click-through video for reporting_script_1.md: drives the reporting
// dashboard in Chrome, with two short tablet scenes in the monitoring app, and
// writes an MP4 per part, the whole video joined up, and when each scene starts.
//
// Run from monitoring/, with `pnpm dev` running here and `composer run dev` in reporting/:
//   pnpm dlx tsx scripts/record-reporting.ts            (every part, about 30 minutes)
//   pnpm dlx tsx scripts/record-reporting.ts --part=4   (one part)
//   pnpm dlx tsx scripts/record-reporting.ts --check    (no pauses or video, a screenshot per scene)
//
// Before and after, the demo data is reset (seed-showcase-couchdb.ts) and synced
// to reporting. The sync never deletes, so rows the recording added to reporting
// (Tendai's new visit and its gap) are removed again afterwards.
import { execSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { chromium, type Locator, type Page } from 'playwright'
import ffmpegPath from 'ffmpeg-static'
import {
  CHECK, CURSOR_SCRIPT, Director, gapCard, openJourney, part4 as recordTendaiVisit, sleep, startRecorder,
} from './record-walkthrough'

const REPORTING_URL = process.env.REPORTING_URL ?? 'http://127.0.0.1:8000'
const APP_URL = process.env.APP_URL ?? 'http://localhost:3005' // devServer.port in nuxt.config.ts
const REPORTING_DIR = '../reporting'
const OUT_DIR = 'recordings/reporting'
// Wide enough for Journey Status's columns; scaled to a 1920×1200 video.
const VIEWPORT = { width: 1600, height: 1000 }
const SCALE = 1.2

const ONLY = process.argv.find(arg => arg.startsWith('--part='))?.split('=')[1]

const TENDAI_DIABETES = 'b399211f-aa73-56fc-be44-edb0b12f3aae::diabetes'
const SIMBARASHE_EPILEPSY = '0c102e19-d716-524e-8f2d-90ca1bd8b19e::epilepsy'
const SEIZURE_GAP = 'Seizure history does not include a witness account'

// ── Reporting helpers ───────────────────────────────────────────────────────
// Report pages repeat their labels inside the closed Insights panel, so pointing
// and tapping skip anything hidden.
class ReportingDirector extends Director {
  override async point(target: Locator) {
    await super.point(target.filter({ visible: true }))
  }

  override async tap(target: Locator) {
    await super.tap(target.filter({ visible: true }))
  }
}

const nav = (page: Page, name: string) =>
  page.locator('aside nav').getByRole('link', { name: new RegExp(`^${name}`) })

const filter = (page: Page, label: string) =>
  page.locator(`xpath=//label[normalize-space()='${label}']/following-sibling::select[1]`)

const row = (page: Page, ...texts: string[]) =>
  texts.reduce((rows: Locator, text) => rows.filter({ hasText: text }), page.locator('tbody tr'))

/** Waits for an Inertia visit started from `from` to finish, so the next step sees the new page. */
async function settle(page: Page, from?: string) {
  if (from) await page.waitForURL(url => url.href !== from, { timeout: 15000 })
  await page.waitForLoadState('networkidle')
  await sleep(300)
}

/**
 * Taps a link and waits for the page it opens. Links that wrap onto two lines
 * have a gap in the middle of their box, so the click itself is Playwright's.
 */
async function follow(page: Page, d: ReportingDirector, target: Locator) {
  const from = page.url()
  await d.point(target)
  if (!CHECK) await sleep(250)
  await target.filter({ visible: true }).first().click()
  await settle(page, from)
}

async function open(page: Page, d: ReportingDirector, name: string) {
  if (new URL(page.url()).pathname === new URL(await nav(page, name).first().getAttribute('href') ?? '/', page.url()).pathname) return d.point(nav(page, name))
  await follow(page, d, nav(page, name))
}

async function choose(page: Page, d: ReportingDirector, label: string, option: string) {
  const select = filter(page, label)
  await d.point(select)
  const from = page.url()
  await select.selectOption({ label: option })
  await settle(page, from)
  // A filter that silently does nothing would put the wrong figures on camera.
  const shown = await filter(page, label).evaluate((el: HTMLSelectElement) => el.options[el.selectedIndex]?.text.trim())
  if (shown !== option) throw new Error(`The ${label} filter shows "${shown}", not "${option}"`)
}

async function gotoReporting(page: Page, path: string) {
  await page.goto(`${REPORTING_URL}${path}`, { waitUntil: 'networkidle' })
}

// ── Data ────────────────────────────────────────────────────────────────────
function syncReporting() {
  execSync('php artisan sync:couchdb', { cwd: REPORTING_DIR, stdio: 'ignore' })
}

function resetDemoData() {
  execSync('pnpm dlx tsx scripts/seed-showcase-couchdb.ts', { env: { ...process.env, SHOWCASE_RESET: '1' }, stdio: 'ignore' })
  syncReporting()
}

function tinker(code: string, env: Record<string, string> = {}): string {
  return execSync(`php artisan tinker --execute="${code}"`, { cwd: REPORTING_DIR, env: { ...process.env, ...env } }).toString().trim()
}

type Snapshot = { sessions: string[], gaps: string[] }

function reportingIds(): Snapshot {
  const output = tinker('echo json_encode([\'sessions\' => DB::table(\'evaluation_sessions\')->pluck(\'id\'), \'gaps\' => DB::table(\'gap_entries\')->pluck(\'id\')]);')
  return JSON.parse(output.split('\n').filter(line => line.startsWith('{')).pop()!)
}

/** Removes sessions and gaps added to reporting since the snapshot. */
function removeAddedRows(before: Snapshot) {
  const now = reportingIds()
  const sessions = now.sessions.filter(id => !before.sessions.includes(id))
  const gaps = now.gaps.filter(id => !before.gaps.includes(id))
  if (!sessions.length && !gaps.length) return
  tinker(
    '$ids = json_decode(getenv(\'PURGE\'), true);'
    + ' DB::table(\'session_item_scores\')->whereIn(\'session_id\', $ids[\'sessions\'])->delete();'
    + ' DB::table(\'evaluation_sessions\')->whereIn(\'id\', $ids[\'sessions\'])->delete();'
    + ' DB::table(\'gap_entries\')->whereIn(\'id\', $ids[\'gaps\'])->delete();',
    { PURGE: JSON.stringify({ sessions, gaps }) },
  )
  execSync('php artisan cache:clear-reports --all', { cwd: REPORTING_DIR, stdio: 'ignore' })
  console.log(`Removed ${sessions.length} session(s) and ${gaps.length} gap(s) the recording added to reporting`)
}

/** Records Tendai's visit from the monitoring video on the tablet, off camera. */
async function saveTendaiVisitOffCamera(tablet: Page) {
  const d = new Director(tablet, OUT_DIR)
  d.begin(false, 0)
  await recordTendaiVisit(tablet, d)
  await tablet.getByRole('button', { name: 'Review session' }).click()
  await tablet.getByRole('button', { name: 'Save Session' }).click()
  await tablet.getByRole('button', { name: 'Start New Session' }).waitFor()
  await sleep(4000) // let the tablet push the session to CouchDB
}

// ── Parts ───────────────────────────────────────────────────────────────────
// Scene times are in seconds, from reporting_script_1.md.

async function part1(page: Page, d: ReportingDirector) {
  await d.scene('Introduction', 0, 45, async () => {
    await d.at(3)
    await d.point(page.locator('input[type=email]'))
  })

  await d.scene('Signing in and what you can see', 45, 105, async () => {
    await d.type(page.locator('input[type=email]'), 'admin@penplus.local')
    await d.type(page.locator('input[type=password]'), 'password')
    await follow(page, d, page.locator('button[type=submit]'))
    await d.at(24)
    await d.point(page.locator('aside nav'))
    await d.at(40)
    await d.point(nav(page, 'Hot Spots').getByText('Pro'))
  })

  await d.scene('Insights and filters', 105, 135, async () => {
    await d.tap(page.locator('details summary'))
    await d.at(14)
    await d.tap(page.locator('details summary'))
  })

  await d.scene('The dashboard', 135, 210, async () => {
    await d.at(2)
    await d.point(page.getByText('Evaluation journeys'))
    await d.at(14)
    await d.point(page.getByText('Basic competence'))
    await d.at(24)
    await d.point(page.getByText('Open gaps'))
    await d.at(36)
    await d.point(page.getByRole('heading', { name: 'Competence by tool' }))
    await d.at(48)
    await d.point(page.getByRole('heading', { name: 'Active journeys' }))
  })
}

async function part2(page: Page, d: ReportingDirector) {
  await d.scene('Finding a mentee', 210, 255, async () => {
    await open(page, d, 'Journey Status')
    await d.at(6)
    await choose(page, d, 'Mentee', 'Tendai Moyo')
    await d.at(18)
    await d.point(row(page, 'Diabetes Mellitus').getByText(/35 of 37/))
  })

  await d.scene('Every visit', 255, 330, async () => {
    await follow(page, d, row(page, 'Diabetes Mellitus').locator('a[href^="/journey-sessions"]'))
    const visits = page.locator('tbody tr').filter({ has: page.locator('a[href^="/sessions/"]') })
    for (const [index, at] of [[0, 16], [1, 22], [2, 28], [3, 34]] as const) {
      await d.at(at)
      await d.point(visits.nth(index).getByText(/of 37/))
    }
    await d.at(50)
    await d.point(page.getByText(/re-scored on/).last())
  })

  await d.scene('The heatmap', 330, 450, async () => {
    await gotoReporting(page, `/journey-heatmap?group_id=${encodeURIComponent(TENDAI_DIABETES)}`)
    await d.at(4)
    await d.point(page.getByText('Overall trend', { exact: false }))
    await d.at(14)
    await d.point(page.getByText('Needs attention'))
    await d.at(32)
    await d.tap(page.getByRole('button', { name: /Scoring key/ }))
    await d.at(40)
    await d.point(page.locator('table').first().locator('tbody tr').nth(2))
    await d.at(56)
    await d.tap(page.getByRole('button', { name: /Scoring key/ }))
    await d.at(64)
    const d13 = page.locator('tr').filter({ has: page.getByText('D13', { exact: true }) })
    await d.point(d13.locator('td span[title^="Mentee:"]'))
    await d.at(80)
    await d.point(page.locator('span.ring-red-500'))
    await d.at(96)
    await d.point(d13.locator('td').last())
  })

  await d.scene('One visit in detail', 450, 510, async () => {
    await page.goBack({ waitUntil: 'networkidle' })
    await follow(page, d, page.locator('a[href^="/sessions/"]').nth(1))
    await d.at(10)
    await d.point(page.getByRole('heading', { name: 'Score Distribution' }))
    await d.at(26)
    await d.point(page.getByText(/vs previous scores/))
    await d.at(44)
    await d.point(page.getByRole('button', { name: /Print/ }))
  })

  await d.scene('Progress as a chart', 510, 540, async () => {
    await open(page, d, 'Score Trajectory')
    await choose(page, d, 'Tool', 'Diabetes Mellitus')
    await choose(page, d, 'Journey', 'Tendai Moyo (4 sessions)')
    await d.point(page.locator('.apexcharts-canvas'))
  })

  await d.scene("Tendai's open gap", 540, 570, async () => {
    await gotoReporting(page, `/journey-gaps?group_id=${encodeURIComponent(TENDAI_DIABETES)}`)
    await d.at(4)
    await d.point(page.getByText('Annual kidney screening'))
  })
}

async function part3(page: Page, d: ReportingDirector) {
  await d.scene('The visit on the tablet', 570, 615, async () => {
    await page.goto(`${APP_URL}/`, { waitUntil: 'domcontentloaded' })
    await openJourney(page, d, 'Tendai', /Diabetes Mellitus/)
    await d.at(10)
    await d.point(page.getByText(/items? not assessable/))
    syncReporting()
  })

  await d.scene('The journey in reporting', 615, 675, async () => {
    await gotoReporting(page, '/journey-status')
    await choose(page, d, 'Mentee', 'Tendai Moyo')
    await d.at(8)
    await d.point(row(page, 'Diabetes Mellitus').getByText(/Fully Competent/))
    await d.at(26)
    await follow(page, d, row(page, 'Diabetes Mellitus').locator('a[href^="/journey-heatmap"]'))
    await d.at(34)
    const d23 = page.locator('tr').filter({ has: page.getByText('D23', { exact: true }) })
    await d.point(d23.locator('td').last())
  })

  await d.scene('The programme view updates', 675, 720, async () => {
    await open(page, d, 'Dashboard')
    await d.point(page.getByRole('heading', { name: 'Recent completions' }))
    await d.at(14)
    await open(page, d, 'Time to Compet')
    await d.point(page.locator('table').last())
  })
}

async function part4(page: Page, d: ReportingDirector) {
  await d.scene('Struggling mentees', 720, 765, async () => {
    await open(page, d, 'Struggling Mentees')
    await d.at(10)
    await d.point(page.locator('.apexcharts-canvas'))
    await d.at(28)
    await d.point(page.locator('.apexcharts-canvas').first().getByText('Simbarashe Gumbo'))
  })

  await d.scene('High-risk alerts', 765, 825, async () => {
    await open(page, d, 'High-Risk Alerts')
    await d.at(16)
    await d.point(row(page, 'Simbarashe Gumbo', 'D17'))
    await d.at(26)
    await d.point(row(page, 'Simbarashe Gumbo', 'E10'))
  })

  await d.scene("Simbarashe's gaps", 825, 870, async () => {
    await follow(page, d, row(page, 'Simbarashe Gumbo', 'E10').locator('a[href^="/journey-sessions"]'))
    await d.point(page.getByText(/0 of 16/).last())
    await d.at(16)
    await gotoReporting(page, `/journey-gaps?group_id=${encodeURIComponent(SIMBARASHE_EPILEPSY)}`)
    await d.point(row(page, SEIZURE_GAP).getByText('Overdue'))
  })

  await d.scene('Finding overdue gaps', 870, 915, async () => {
    await open(page, d, 'Gap Overview')
    await d.point(page.getByText('Open gaps'))
    await d.at(18)
    await gotoReporting(page, '/gap-list')
    await choose(page, d, 'Resolution', 'Overdue')
    await d.point(row(page, SEIZURE_GAP))
  })

  await d.scene('The gap and its history', 915, 975, async () => {
    await follow(page, d, row(page, SEIZURE_GAP).locator('a[href^="/gap-report/"]'))
    await d.at(4)
    await d.point(page.getByText('Overdue'))
    await d.at(12)
    await d.point(page.getByText('Address By'))
    await d.at(22)
    await d.point(page.getByText('History', { exact: true }))
    await d.at(32)
    await d.point(page.getByText('Practise witness history on the next two visits'))
  })

  await d.scene('Resolving it on the tablet', 975, 1020, async () => {
    await page.goto(`${APP_URL}/gaps`, { waitUntil: 'domcontentloaded' })
    await d.tap(page.getByRole('tab', { name: /Being addressed/ }))
    const heading = await page.locator('section').filter({ hasText: 'Simbarashe Gumbo' }).first().innerText()
    const lastVisit = new Date(/last visit (\d+ \w+ \d{4})/.exec(heading)![1]!)
    await d.tap(gapCard(page, SEIZURE_GAP).getByRole('button', { name: 'Update status' }))
    const modal = page.getByRole('dialog')
    await d.tap(modal.getByRole('radio', { name: /Resolved/ }))
    const day = `${lastVisit.getFullYear()}-${String(lastVisit.getMonth() + 1).padStart(2, '0')}-${String(lastVisit.getDate()).padStart(2, '0')}`
    await d.setDate(modal.locator('input[type="date"]'), day)
    await d.type(modal.locator('textarea'), 'Now takes a witness account at every visit')
    await d.tap(modal.getByRole('button', { name: 'Save' }))
    await sleep(4000) // let the tablet push the change to CouchDB
    syncReporting()
  })

  await d.scene('The resolution in reporting', 1020, 1080, async () => {
    await page.goBack({ waitUntil: 'networkidle' }).catch(() => {})
    await gotoReporting(page, '/gap-list?status=resolved')
    await follow(page, d, row(page, SEIZURE_GAP).locator('a[href^="/gap-report/"]'))
    await d.at(4)
    await d.point(page.getByText('Resolved'))
    await d.at(10)
    await d.point(page.getByText('History', { exact: true }))
    await d.at(36)
    await open(page, d, 'Gap Overview')
    await d.point(page.getByText('Open gaps', { exact: true }))
  })
}

async function part5(page: Page, d: ReportingDirector) {
  await d.scene('Choosing a group', 1080, 1125, async () => {
    await open(page, d, 'Journey Status')
    await d.at(4)
    await choose(page, d, 'District', 'Masvingo')
    await d.at(18)
    await d.point(page.getByText(/Showing 1–7 of 7/))
    await d.at(26)
    await d.point(row(page, 'Rumbidzai Zhou', 'Diabetes Mellitus'))
  })

  await d.scene('How the group progresses', 1125, 1185, async () => {
    await open(page, d, 'Cohort Progress')
    await choose(page, d, 'District', 'Masvingo')
    await d.at(12)
    await d.point(row(page, '44%'))
    await d.at(28)
    await choose(page, d, 'District', 'Chiredzi')
    await d.at(34)
    await d.point(row(page, '76%'))
  })

  await d.scene('Who in the group needs help', 1185, 1230, async () => {
    await open(page, d, 'Struggling Mentees')
    await choose(page, d, 'District', 'Masvingo')
    await d.at(14)
    await d.point(page.locator('.apexcharts-canvas').first().getByText('Tafadzwa Mhlanga'))
    await d.at(22)
    await d.point(page.locator('.apexcharts-canvas').first().getByText('Simbarashe Gumbo'))
  })

  await d.scene("Who hasn't been visited", 1230, 1275, async () => {
    await open(page, d, 'Needs Attention')
    await choose(page, d, 'District', 'Masvingo')
    await d.at(14)
    await d.point(page.locator('tbody tr'))
    await d.at(26)
    await d.point(page.getByRole('link', { name: /Print/ }).or(page.getByRole('button', { name: /Print/ })))
  })

  await d.scene("What the group hasn't covered", 1275, 1335, async () => {
    await open(page, d, 'Competency Coverage')
    await choose(page, d, 'District', 'Masvingo')
    await d.at(14)
    await d.point(row(page, 'Tafadzwa Mhlanga', 'Chronic Kidney'))
    await d.at(22)
    await d.tap(row(page, 'Tafadzwa Mhlanga', 'Chronic Kidney').getByRole('button', { name: 'Show items' }))
    await d.at(40)
    await d.point(filter(page, 'Evaluator'))
  })

  await d.scene('Facilities in the group', 1335, 1380, async () => {
    await open(page, d, 'Not Assessable')
    await d.at(4)
    await d.point(row(page, 'Musisinyane', 'Medicine not available'))
    await d.at(26)
    await d.point(filter(page, 'Facility'))
  })

  await d.scene('Who is mentoring the group', 1380, 1425, async () => {
    await open(page, d, 'Evaluator Activity')
    await choose(page, d, 'District', 'Masvingo')
    await d.at(12)
    await d.point(page.locator('tbody').last())
    await d.at(28)
    await d.point(filter(page, 'Month'))
  })
}

async function part6(page: Page, d: ReportingDirector) {
  await d.scene('Tools side by side', 1425, 1485, async () => {
    await open(page, d, 'Score Distribution')
    await d.at(4)
    await d.point(page.getByText(/% Goal/))
    await d.at(20)
    await d.point(row(page, 'Heart Diseases'))
    await d.at(32)
    await d.point(row(page, 'Epilepsy'))
    await d.at(38)
    await d.point(row(page, 'Severe Hypertension'))
    await d.at(44)
    await d.point(row(page, 'Respiratory Diseases'))
  })

  await d.scene('Hot spots', 1485, 1545, async () => {
    await open(page, d, 'Hot Spots')
    await d.at(4)
    await d.point(page.getByRole('heading', { name: 'Performance by Tool' }))
    await d.at(16)
    await d.point(page.locator('.apexcharts-canvas'))
    await d.at(28)
    await choose(page, d, 'District', 'Masvingo')
    await d.point(page.getByRole('heading', { name: 'Performance by Tool' }))
  })

  await d.scene('Inside a tool', 1545, 1620, async () => {
    await open(page, d, 'Tool Analysis')
    await choose(page, d, 'Tool', 'Severe Hypertension')
    await d.at(10)
    await d.point(page.getByText(/Weakest:/))
    await d.at(24)
    await d.point(page.getByText('Needs the most attention'))
    await d.at(32)
    await d.point(page.getByText(/^H15$/))
    await d.at(40)
    await d.point(page.getByText(/^H17$/))
  })

  await d.scene('Who needs it', 1620, 1665, async () => {
    await open(page, d, 'Low-Score Watc')
    await choose(page, d, 'Tool', 'Severe Hypertension')
    await d.at(16)
    await d.point(page.locator('tbody tr').first().locator('a').last())
  })

  await d.scene('Gaps by tool', 1665, 1710, async () => {
    await open(page, d, 'Gap Overview')
    await d.at(6)
    await d.point(page.getByRole('heading', { name: /Gaps by Tool/ }))
    await d.at(22)
    await choose(page, d, 'Domain', 'Clinical Skills')
  })

  await d.scene('Echocardiogram activity', 1710, 1755, async () => {
    await open(page, d, 'Echo Activity')
    await d.at(4)
    await d.point(page.getByText('Echocardiograms performed'))
    await d.at(14)
    await d.point(page.locator('.apexcharts-canvas'))
    await d.at(26)
    await d.point(row(page, 'Kudzai Banda'))
  })
}

async function part7(page: Page, d: ReportingDirector) {
  await d.scene('Exports', 1755, 1800, async () => {
    await open(page, d, 'Exports')
    await d.at(6)
    await d.point(page.getByRole('button', { name: /Generate all reports/ }))
    await d.at(18)
    await d.point(page.getByRole('link', { name: 'Download' }))
  })

  await d.scene('Close', 1800, 1830, async () => {
    await open(page, d, 'Dashboard')
  })
}

const PARTS: Array<{ part: number, start: number, record: (page: Page, d: ReportingDirector) => Promise<void> }> = [
  { part: 1, start: 0, record: part1 },
  { part: 2, start: 210, record: part2 },
  { part: 3, start: 570, record: part3 },
  { part: 4, start: 720, record: part4 },
  { part: 5, start: 1080, record: part5 },
  { part: 6, start: 1425, record: part6 },
  { part: 7, start: 1755, record: part7 },
]

// ── Run ─────────────────────────────────────────────────────────────────────
function joinParts(files: string[]) {
  writeFileSync(`${OUT_DIR}/parts.txt`, files.map(file => `file '${file.replace(`${OUT_DIR}/`, '')}'`).join('\n'))
  execSync(`"${ffmpegPath}" -y -f concat -safe 0 -i ${OUT_DIR}/parts.txt -c copy -movflags +faststart ${OUT_DIR}/reporting-walkthrough.mp4`, { stdio: 'ignore' })
  rmSync(`${OUT_DIR}/parts.txt`)
}

async function main() {
  const selected = ONLY ? PARTS.filter(entry => entry.part === Number(ONLY)) : PARTS
  if (!selected.length) throw new Error(`There is no part ${ONLY}.`)
  mkdirSync(OUT_DIR, { recursive: true })

  console.log('Resetting the demo data')
  resetDemoData()
  const before = reportingIds()
  execSync('php artisan export:reports --all', { cwd: REPORTING_DIR, stdio: 'ignore' })
  execSync('php artisan cache:clear-reports --all', { cwd: REPORTING_DIR, stdio: 'ignore' })

  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE })
  await context.addInitScript(CURSOR_SCRIPT)
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const d = new ReportingDirector(page, OUT_DIR)

  try {
    // The tablet needs its identity, and part 3 needs Tendai's visit already saved
    // (not yet synced to reporting). Both happen off camera, on a second page.
    const tablet = await context.newPage()
    tablet.setDefaultTimeout(30000)
    await tablet.goto(`${APP_URL}/setup`, { waitUntil: 'domcontentloaded', timeout: 120000 })
    await tablet.locator('ul li').filter({ hasText: 'Evaluator User' }).click({ timeout: 120000 })
    await tablet.getByText('Up to date').waitFor({ timeout: 60000 })
    if (selected.some(entry => entry.part >= 3)) await saveTendaiVisitOffCamera(tablet)
    await tablet.close()

    // A part on its own needs the state the earlier parts leave behind.
    if (ONLY && Number(ONLY) > 1) {
      await gotoReporting(page, '/login')
      await page.fill('input[type=email]', 'admin@penplus.local')
      await page.fill('input[type=password]', 'password')
      await Promise.all([page.waitForURL(url => !url.pathname.startsWith('/login')), page.click('button[type=submit]')])
      if (Number(ONLY) > 3) syncReporting()
    }
    else {
      await gotoReporting(page, '/login')
    }

    const files: string[] = []
    for (const { part, start, record } of selected) {
      console.log(`Part ${part}`)
      const file = `${OUT_DIR}/part-${part}.mp4`
      const stop = CHECK ? null : await startRecorder(page, file, VIEWPORT, SCALE)
      d.begin(true, start)
      try {
        await record(page, d)
      }
      finally {
        await stop?.()
      }
      files.push(file)
    }

    writeFileSync(`${OUT_DIR}/cues${ONLY ? `-part-${ONLY}` : ''}.txt`, `${d.cues.join('\n')}\n`)
    if (!CHECK && !ONLY) joinParts(files)
    console.log(CHECK ? `Screenshots in ${OUT_DIR}/` : `Saved in ${OUT_DIR}/`)
  }
  catch (error) {
    await page.screenshot({ path: `${OUT_DIR}/failed.png` }).catch(() => {})
    throw error
  }
  finally {
    await browser.close()
    console.log('Resetting the demo data')
    resetDemoData()
    removeAddedRows(before)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
