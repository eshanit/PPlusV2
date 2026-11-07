<script setup>
import Badge from '../../components/ui/Badge.vue';
import Card from '../../components/ui/Card.vue';
import InsightsPanel from '../../components/InsightsPanel.vue';
import EchoActivityCard from '../../components/EchoActivityCard.vue';
import ScoreKey from '../../components/ScoreKey.vue';
import { NOT_ASSESSABLE_LABELS } from '../../notAssessable';
import { scoreMeaning } from '../../scoreMeanings';
import AppLayout from '../../layouts/AppLayout.vue';
import { Head, Link } from '@inertiajs/vue3';
import { AlertTriangle, ArrowLeft, ArrowUpRight, Award, ChevronRight, Download, Eye, Info, MapPin, Printer, TrendingDown, TrendingUp } from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref } from 'vue';

defineOptions({ layout: AppLayout });

const props = defineProps({
    journey: { type: Object, default: null },
    sessions: { type: Array, default: () => [] },
    rows: { type: Array, default: () => [] },
    openGapDomainCounts: { type: Object, default: () => ({}) },
    latestSupervisionLevel: { type: String, default: null },
    echoVisits: { type: Array, default: () => [] },
});

// Print setup lives on this page only (removed on unmount) so it never
// leaks landscape/color-adjust rules onto other reports' print output.
// The sidebar/navbar themselves are hidden globally via AppLayout's own
// print:hidden classes.
const PRINT_STYLE_ID = 'journey-heatmap-print-style';

onMounted(() => {
    const style = document.createElement('style');
    style.id = PRINT_STYLE_ID;
    style.textContent = `
        @media print {
            @page { size: landscape; margin: 10mm; }
            .journey-heatmap-report, .journey-heatmap-report * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
            }
            .journey-heatmap-report .heatmap-scroll {
                overflow: visible !important;
            }
        }
    `;
    document.head.appendChild(style);
});

onUnmounted(() => {
    document.getElementById(PRINT_STYLE_ID)?.remove();
});

function printReport() {
    window.print();
}

// Server-rendered PDF (headless Chrome via Browsershot) — always the full,
// all-sessions-included view, independent of the on-screen round toggles.
const pdfUrl = computed(() => `/journey-heatmap/pdf?group_id=${encodeURIComponent(props.journey?.groupId ?? '')}`);

// Every session/round starts included in the comparison. Toggling one off
// excludes it from every average below (the per-item row averages and the
// day-level deltas), recomputed entirely client-side since every raw score
// is already on the page — no server round-trip needed to re-run the compare.
const enabledSessionIds = ref(new Set(props.sessions.map((s) => s.id)));

function toggleSession(id) {
    const next = new Set(enabledSessionIds.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    enabledSessionIds.value = next;
}

function resetToggles() {
    enabledSessionIds.value = new Set(props.sessions.map((s) => s.id));
}

const round2 = (n) => Math.round(n * 100) / 100;

// A row's latest entry across the currently-enabled sessions, by the competency
// rule: a score or a not-assessable mark replaces what came before, N/A doesn't.
// Returns { score } or { notAssessable }, or null when nothing has been entered.
function rowLatest(row) {
    let latest = null;
    row.cells.forEach((cell, idx) => {
        if (!enabledSessionIds.value.has(props.sessions[idx]?.id) || !cell.present) return;
        if (cell.notAssessable) latest = { notAssessable: cell.notAssessable };
        else if (cell.score !== null) latest = { score: cell.score };
    });
    return latest;
}

// Sessions are already ordered so same-day rounds are contiguous — group them
// into day columns, then recompute each day's stats from only the enabled
// sessions, so switching sessions off changes what each delta compares.
const dayColumns = computed(() => {
    const groups = [];
    for (const s of props.sessions) {
        const last = groups[groups.length - 1];
        if (last && last.date === s.date) {
            last.sessions.push(s);
        } else {
            groups.push({ date: s.date, sessions: [s] });
        }
    }

    // Sessions evaluate different items, so deltas compare item by item, never
    // session averages. Day over day: each item's latest score that day against
    // its latest score on an earlier enabled day. Within a day: the last enabled
    // round against the first, on items scored in both.
    const scoreIn = (row, sessionId) => {
        const cell = row.cells[props.sessions.findIndex((s) => s.id === sessionId)];
        return cell?.present && cell.score !== null ? cell.score : null;
    };
    const latestIn = (row, sessions) =>
        sessions.reduce((latest, s) => scoreIn(row, s.id) ?? latest, null);
    const meanChange = (pairs) =>
        pairs.length > 0 ? round2(pairs.reduce((sum, [before, after]) => sum + (after - before), 0) / pairs.length) : null;

    const earlier = [];
    let prevDate = null;
    for (const g of groups) {
        const enabled = g.sessions.filter((s) => enabledSessionIds.value.has(s.id));

        const dayPairs = props.rows
            .map((row) => [latestIn(row, earlier), latestIn(row, enabled)])
            .filter(([before, after]) => before !== null && after !== null);
        const roundPairs = enabled.length > 1
            ? props.rows
                .map((row) => [scoreIn(row, enabled[0].id), scoreIn(row, enabled[enabled.length - 1].id)])
                .filter(([before, after]) => before !== null && after !== null)
            : [];

        g.enabledCount = enabled.length;
        g.intraDayDelta = meanChange(roundPairs);
        g.intraDayItems = roundPairs.length;
        g.dayOverDayDelta = meanChange(dayPairs);
        g.dayOverDayItems = dayPairs.length;
        g.prevDate = prevDate;

        if (enabled.length > 0) {
            earlier.push(...enabled);
            prevDate = g.date;
        }
    }
    return groups;
});

const statusVariant = (status) => ({
    fully_competent: 'success',
    basic_competent: 'secondary',
    in_progress: 'warning',
}[status] ?? 'outline');

const statusLabel = (status) => ({
    fully_competent: 'Fully Competent',
    basic_competent: 'Basic Competent',
    in_progress: 'In Progress',
}[status] ?? status);

// Per-item regression flags, using the same day/round segmentation as the
// header deltas above. Within a day with more than one enabled round, the
// day's last enabled round is flagged if it fell versus the day's first
// enabled round. Across days, a day's first enabled round is flagged if it
// fell versus the nearest earlier day's last enabled round (mirrors
// dayOverDayDelta — same "skip fully-excluded days" behaviour). Returns a
// Map of sessionId → reason string for the flagged cell in this row.
function regressedCells(row) {
    const flags = new Map();
    const cellFor = (sessionId) => {
        const idx = props.sessions.findIndex((s) => s.id === sessionId);
        return idx === -1 ? null : row.cells[idx];
    };

    let prevLastSession = null;
    for (const group of dayColumns.value) {
        const enabled = group.sessions.filter((s) => enabledSessionIds.value.has(s.id));
        if (enabled.length === 0) continue;

        const firstSession = enabled[0];
        const lastSession = enabled[enabled.length - 1];
        const firstCell = cellFor(firstSession.id);
        const lastCell = cellFor(lastSession.id);

        if (
            enabled.length > 1 &&
            firstCell?.present && firstCell.score !== null &&
            lastCell?.present && lastCell.score !== null &&
            lastCell.score < firstCell.score
        ) {
            flags.set(lastSession.id, `Regressed within ${group.date}: was ${firstCell.score}, now ${lastCell.score}`);
        }

        if (prevLastSession) {
            const prevCell = cellFor(prevLastSession.id);
            if (
                prevCell?.present && prevCell.score !== null &&
                firstCell?.present && firstCell.score !== null &&
                firstCell.score < prevCell.score
            ) {
                flags.set(firstSession.id, `Regressed vs ${prevLastSession.date}: was ${prevCell.score}, now ${firstCell.score}`);
            }
        }

        prevLastSession = lastSession;
    }

    return flags;
}

// Group rows by category, with regression flags attached per row so the
// template doesn't recompute them once per cell.
const groupedRows = computed(() => {
    const map = new Map();
    for (const row of props.rows) {
        if (!map.has(row.category)) {
            map.set(row.category, []);
        }
        map.get(row.category).push({ ...row, regressions: regressedCells(row) });
    }
    return [...map.entries()].map(([category, rows]) => ({ category, rows }));
});

// ---- Insights -------------------------------------------------------
// Everything below is derived from the same enabled-session window as the
// table (toggling a round off updates the insights alongside the heatmap).

const enabledSessionsOrdered = computed(() => props.sessions.filter((s) => enabledSessionIds.value.has(s.id)));

// A row's scores across only the enabled sessions, in chronological order,
// skipping rounds where the item wasn't scored (N/A or not in that session).
function observedScores(row) {
    return props.sessions
        .map((s, idx) => ({ id: s.id, score: row.cells[idx]?.present ? row.cells[idx].score : null }))
        .filter((e) => enabledSessionIds.value.has(e.id) && e.score !== null);
}

// Insights compare each item's latest score with the score before it, never
// averages: mentors score only what they observed, and an item stands where
// its latest score puts it (the competency rule). The red cell rings in the
// table still mark every historical drop.
const COMPETENT_SCORE = 4;
const INSIGHT_LIMIT = 6;

const itemInsights = computed(() =>
    props.rows.map((row) => {
        const obs = observedScores(row);
        const last = obs.length > 0 ? obs[obs.length - 1].score : null;
        const previous = obs.length > 1 ? obs[obs.length - 2].score : null;
        return {
            row,
            obs,
            last,
            previous,
            change: previous !== null ? last - previous : null,
            regressions: regressedCells(row),
        };
    }),
);

// Share of each area's evaluated items whose latest score is 4 or 5.
const categoryStats = computed(() => {
    const map = new Map();
    for (const { row, last } of itemInsights.value) {
        if (last === null) continue;
        if (!map.has(row.category)) map.set(row.category, { achieved: 0, evaluated: 0 });
        const stat = map.get(row.category);
        stat.evaluated++;
        if (last >= COMPETENT_SCORE) stat.achieved++;
    }
    return [...map.entries()]
        .map(([category, s]) => ({ category, ...s, pct: Math.round((s.achieved / s.evaluated) * 100) }))
        .sort((a, b) => b.pct - a.pct || b.evaluated - a.evaluated);
});

const strongCategories = computed(() => categoryStats.value.filter((c) => c.achieved === c.evaluated).slice(0, 3));

const achievedItems = computed(() => itemInsights.value.filter((i) => i.last !== null && i.last >= COMPETENT_SCORE));

const strongItems = computed(() =>
    [...achievedItems.value].sort((a, b) => b.last - a.last || (b.change ?? 0) - (a.change ?? 0)).slice(0, 5),
);

// Every evaluated item not yet achieved, lowest latest score first, critical first within a score.
const notAchieved = computed(() =>
    itemInsights.value
        .filter((i) => i.last !== null && i.last < COMPETENT_SCORE)
        .sort((a, b) => a.last - b.last || Number(b.row.isCritical) - Number(a.row.isCritical)),
);
const needsAttention = computed(() => notAchieved.value.slice(0, INSIGHT_LIMIT));

const mostImproved = computed(() =>
    itemInsights.value
        .filter((i) => i.change !== null && i.change >= 1)
        .sort((a, b) => b.change - a.change)
        .slice(0, 5),
);

// Latest score below the one before it.
const regressedItems = computed(() =>
    itemInsights.value
        .filter((i) => i.change !== null && i.change < 0)
        .sort((a, b) => a.change - b.change || a.last - b.last),
);

// Not achieved, and the latest score is the same as the one before it.
const stuckItems = computed(() =>
    itemInsights.value
        .filter((i) => i.change === 0 && i.last < COMPETENT_SCORE)
        .sort((a, b) => a.last - b.last || Number(b.row.isCritical) - Number(a.row.isCritical)),
);

// Required items achieved (latest score 4 or 5) after the first included
// session versus after the latest one. Session averages aren't compared
// because each session covers a different set of items.
const overallTrend = computed(() => {
    const sessions = enabledSessionsOrdered.value;
    const required = props.rows.filter((row) => !row.isAdvanced);
    const achievedAfter = (count) => {
        const ids = new Set(sessions.slice(0, count).map((s) => s.id));
        return required.filter((row) => {
            const scored = props.sessions
                .map((s, idx) => (ids.has(s.id) && row.cells[idx]?.present ? row.cells[idx].score : null))
                .filter((score) => score !== null);
            return scored.length > 0 && scored[scored.length - 1] >= COMPETENT_SCORE;
        }).length;
    };
    if (sessions.length === 0) return { from: null, to: null, total: required.length, delta: null };

    const from = achievedAfter(1);
    const to = achievedAfter(sessions.length);
    return { from, to, total: required.length, delta: sessions.length > 1 ? to - from : null };
});

// ---- Phase advancement, supervision & gap domains --------------------
// Straight from the PEN-Plus Mentorship Tool's own phase-graduation rule:
// Initial Intensive → Ongoing needs ≥70% of basic (non-advanced) competencies
// scoring ≥3 "on repeated observations"; Ongoing → Supervision needs ≥70%
// scoring ≥4. Mentor/autonomy scoring was dropped per product decision, so
// mentee score stands in for "autonomy" here. Supervision is the terminal
// phase — there's no further threshold to show once a mentee is there.

const PHASE_LABELS = { initial_intensive: 'Initial Intensive', ongoing: 'Ongoing', supervision: 'Supervision' };
const PHASE_TARGET_SCORE = { initial_intensive: 3, ongoing: 4 };
const PHASE_NEXT = { initial_intensive: 'ongoing', ongoing: 'supervision' };

const phaseLabel = (phase) => PHASE_LABELS[phase] ?? phase ?? '—';

const phaseAdvancement = computed(() => {
    const currentPhase = enabledSessionsOrdered.value[enabledSessionsOrdered.value.length - 1]?.phase ?? null;

    if (currentPhase === 'supervision') {
        return { state: 'final', currentPhase };
    }
    if (!currentPhase || !(currentPhase in PHASE_TARGET_SCORE)) {
        return { state: 'unknown', currentPhase };
    }

    const target = PHASE_TARGET_SCORE[currentPhase];
    const basicEvaluated = itemInsights.value.filter((i) => !i.row.isAdvanced && i.last !== null);
    const atTarget = basicEvaluated.filter((i) => i.last >= target);
    // Below-target items, closest to clearing the bar first — these are the
    // quickest wins for the next mentorship visit.
    const belowTarget = basicEvaluated.filter((i) => i.last < target).sort((a, b) => b.last - a.last);
    const percent = basicEvaluated.length > 0 ? Math.round((atTarget.length / basicEvaluated.length) * 100) : null;
    const itemsNeeded = basicEvaluated.length > 0 ? Math.max(0, Math.ceil(basicEvaluated.length * 0.7) - atTarget.length) : null;

    return {
        state: 'progressing',
        currentPhase,
        target,
        percent,
        evaluatedCount: basicEvaluated.length,
        atTargetCount: atTarget.length,
        itemsNeeded,
        belowTargetItems: belowTarget,
        nextPhase: PHASE_NEXT[currentPhase],
        ready: percent !== null && percent >= 70,
    };
});

// The "Phase progress" tile's info tooltip — an M&E officer needs a verdict
// and what to act on next, not just the raw rule the percentage is based on.
const phaseAdvancementTooltip = computed(() => {
    const a = phaseAdvancement.value;

    if (a.state === 'final') {
        return 'In Supervision — the terminal phase. Focus on random audits and quality oversight rather than direct teaching; log any new gaps found.';
    }

    if (a.state === 'unknown') {
        return 'No mentorship phase was recorded on the latest included session, so phase-advancement progress can\'t be shown. Record a phase (Initial Intensive / Ongoing / Supervision) on the next session.';
    }

    const currentLabel = phaseLabel(a.currentPhase);
    const nextLabel = phaseLabel(a.nextPhase);

    if (a.ready) {
        return (
            `Ready to advance from ${currentLabel} to ${nextLabel}: ${a.atTargetCount} of ${a.evaluatedCount} ` +
            `basic competencies (${a.percent}%) are scoring ${a.target}+, above the tool's 70% bar.`
        );
    }

    const lines = [
        `Not yet ready to advance from ${currentLabel} to ${nextLabel}: ${a.atTargetCount} of ${a.evaluatedCount} ` +
        `basic competencies (${a.percent}%) score ${a.target}+ — needs ${a.itemsNeeded} more to clear the tool's 70% bar.`,
    ];

    if (a.belowTargetItems.length > 0) {
        const preview = a.belowTargetItems.slice(0, 4).map((i) => `${i.row.number} (${i.last})`).join(', ');
        const more = a.belowTargetItems.length > 4 ? `, +${a.belowTargetItems.length - 4} more` : '';
        lines.push(`Focus next visit on: ${preview}${more}.`);
    }

    return lines.join('\n');
});

const SUPERVISION_LABELS = {
    intensive_mentorship: 'Intensive Mentorship',
    ongoing_mentorship: 'Ongoing Mentorship',
    independent_practice: 'Independent Practice',
};
const supervisionLabel = (level) => SUPERVISION_LABELS[level] ?? level ?? '—';

// Matches the color coding already used for gap domains on the Journey Gaps
// and Gap List pages, for visual consistency across reports.
const DOMAIN_META = {
    knowledge: { label: 'Knowledge', cls: 'bg-blue-100 text-blue-700' },
    critical_reasoning: { label: 'Critical Reasoning', cls: 'bg-purple-100 text-purple-700' },
    clinical_skills: { label: 'Clinical Skills', cls: 'bg-emerald-100 text-emerald-700' },
    communication: { label: 'Communication', cls: 'bg-amber-100 text-amber-700' },
    attitude: { label: 'Attitude', cls: 'bg-rose-100 text-rose-700' },
};
const domainLabel = (domain) => DOMAIN_META[domain]?.label ?? domain;
const domainClass = (domain) => DOMAIN_META[domain]?.cls ?? 'bg-muted text-muted-foreground';

const gapDomainEntries = computed(() =>
    Object.entries(props.openGapDomainCounts ?? {})
        .map(([domain, count]) => ({ domain, count }))
        .sort((a, b) => b.count - a.count),
);

// Cell colour based on score value and present flag
function cellClass(cell) {
    if (!cell.present) return 'bg-muted/20';
    if (cell.notAssessable) return 'bg-slate-300 text-slate-900';
    if (cell.score === null) return 'bg-muted/40 text-muted-foreground';
    if (cell.score >= 4) return 'bg-emerald-100 text-emerald-800';
    if (cell.score === 3) return 'bg-amber-100 text-amber-800';
    return 'bg-red-100 text-red-800';
}

function cellLabel(cell) {
    if (!cell.present) return '';
    if (cell.notAssessable) return '⊘';
    if (cell.score === null) return 'N/A';
    return String(cell.score);
}


// The score's Mentee and Mentor meanings, after the regression reason if there is one.
function cellTooltip(row, idx) {
    const cell = row.cells[idx];
    if (!cell.present) return 'Not evaluated in this session';
    if (cell.notAssessable) return `Not assessable here: ${NOT_ASSESSABLE_LABELS[cell.notAssessable] ?? cell.notAssessable}`;
    if (cell.score === null) return 'N/A — not observed this visit';

    const regression = row.regressions.get(props.sessions[idx]?.id);
    return [regression, scoreMeaning(cell.score)].filter(Boolean).join(' — ');
}

function avgScoreClass(score) {
    if (score == null) return 'text-muted-foreground';
    if (score >= 4) return 'text-emerald-600 font-semibold';
    if (score >= 3) return 'text-amber-600';
    return 'text-red-600 font-semibold';
}
</script>

<template>
    <Head :title="journey ? `Heatmap — ${journey.mentee}` : 'Journey Heatmap'" />

    <main class="journey-heatmap-report mx-auto max-w-full space-y-5 px-4 py-6 sm:px-6 lg:px-8 print:px-0 print:py-0">
        <InsightsPanel
            summary="Compares competency scores across sessions in one mentee-tool journey, including same-day rounds."
            :points="[
                'Columns represent visits ordered by evaluation date and round; the round ordering is important when multiple sessions occur on one day.',
                'Cell colors and values show item-level scores over time. Blank cells mean the item was not recorded for that session; N/A is distinct from a missing score.',
                'Basic competence requires every non-advanced item to reach 4 or 5; advanced items remain visible but do not block basic competence.',
                'Use the dynamic insights below the journey header to identify persistent gaps and next-session priorities, then review the session record for context.',
            ]"
        />

        <!-- No group_id state -->
        <div
            v-if="!journey"
            class="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center"
        >
            <p class="text-sm font-medium text-muted-foreground">No journey selected. Open this page via a journey link.</p>
            <Link href="/journey-status" class="mt-3 text-sm text-primary underline underline-offset-2">
                Go to Journey Status
            </Link>
        </div>

        <template v-else>
            <!-- Breadcrumb -->
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2 text-sm text-muted-foreground print:hidden">
                    <Link href="/journey-status" class="flex items-center gap-1 hover:text-foreground">
                        <ArrowLeft class="size-4" />
                        Journey Status
                    </Link>
                    <ChevronRight class="size-3 opacity-50" />
                    <span class="text-foreground">{{ journey.mentee }} — {{ journey.tool }}</span>
                </div>
                <div class="ml-auto flex items-center gap-2 print:hidden">
                    <button
                        type="button"
                        class="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/50"
                        @click="printReport"
                    >
                        <Printer class="size-3.5" />
                        Print
                    </button>
                    <a
                        :href="pdfUrl"
                        target="_blank"
                        rel="noopener"
                        class="flex items-center gap-1.5 rounded-md border bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
                    >
                        <Download class="size-3.5" />
                        Download PDF
                    </a>
                </div>
            </div>

            <!-- Journey header -->
            <Card class="p-4">
                <div class="flex flex-wrap items-start justify-between gap-4">
                    <div class="space-y-1">
                        <p class="text-lg font-semibold">{{ journey.mentee }}</p>
                        <p class="text-sm text-muted-foreground">{{ journey.tool }}</p>
                        <div class="flex flex-wrap items-center gap-2 pt-1">
                            <span v-if="journey.facility" class="flex items-center gap-1 text-sm text-muted-foreground">
                                <MapPin class="size-3 opacity-60" />
                                {{ journey.facility }}
                            </span>
                            <span v-if="journey.district" class="text-sm text-muted-foreground/60">
                                {{ journey.district }}
                            </span>
                        </div>
                    </div>
                    <div class="flex items-center gap-3">
                        <div class="text-right">
                            <p class="text-xs text-muted-foreground">Sessions</p>
                            <p class="text-2xl font-bold tabular-nums">{{ journey.totalSessions }}</p>
                        </div>
                        <Badge :variant="statusVariant(journey.status)">{{ statusLabel(journey.status) }}</Badge>
                        <Badge v-if="latestSupervisionLevel" variant="outline">
                            {{ supervisionLabel(latestSupervisionLevel) }} recommended
                        </Badge>
                    </div>
                </div>
            </Card>

            <!-- Insights -->
            <Card class="space-y-4 p-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h2 class="text-sm font-semibold">Insights</h2>
                    <p class="text-[11px] text-muted-foreground">
                        Based on <span class="font-medium text-foreground">{{ enabledSessionsOrdered.length }}</span> of
                        {{ sessions.length }} sessions currently included
                    </p>
                </div>

                <!-- Overview stat strip -->
                <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    <div class="rounded-md border p-3">
                        <p class="text-[10px] uppercase tracking-wide text-muted-foreground">Overall trend</p>
                        <div
                            v-if="overallTrend.delta !== null"
                            class="mt-1 flex items-center gap-1 text-lg font-bold"
                            :class="overallTrend.delta >= 0 ? 'text-emerald-600' : 'text-red-600'"
                        >
                            <component :is="overallTrend.delta >= 0 ? TrendingUp : TrendingDown" class="size-4" />
                            {{ overallTrend.delta >= 0 ? '+' : '' }}{{ overallTrend.delta }}
                        </div>
                        <p v-else class="mt-1 text-lg font-bold text-muted-foreground">—</p>
                        <p class="text-[10px] text-muted-foreground">
                            required achieved {{ overallTrend.from ?? '—' }} → {{ overallTrend.to ?? '—' }} of {{ overallTrend.total }}
                        </p>
                    </div>
                    <div class="rounded-md border p-3">
                        <p class="text-[10px] uppercase tracking-wide text-muted-foreground">Open gaps</p>
                        <p class="mt-1 text-lg font-bold" :class="(journey.openGaps ?? 0) > 0 ? 'text-amber-600' : 'text-emerald-600'">
                            {{ journey.openGaps ?? 0 }}
                        </p>
                        <p class="text-[10px] text-muted-foreground">{{ journey.resolvedGaps ?? 0 }} resolved</p>
                    </div>
                    <div class="rounded-md border p-3">
                        <p class="text-[10px] uppercase tracking-wide text-muted-foreground">Regressed</p>
                        <p class="mt-1 text-lg font-bold" :class="regressedItems.length > 0 ? 'text-red-600' : 'text-emerald-600'">
                            {{ regressedItems.length }}
                        </p>
                        <p class="text-[10px] text-muted-foreground">latest score below the previous one</p>
                    </div>
                    <div class="rounded-md border p-3">
                        <p class="text-[10px] uppercase tracking-wide text-muted-foreground">Not yet achieved</p>
                        <p class="mt-1 text-lg font-bold" :class="notAchieved.length > 0 ? 'text-amber-600' : 'text-emerald-600'">
                            {{ notAchieved.length }}
                        </p>
                        <p class="text-[10px] text-muted-foreground">evaluated, latest score below 4 · {{ stuckItems.length }} unchanged</p>
                    </div>
                    <div class="rounded-md border p-3" :title="phaseAdvancementTooltip">
                        <p class="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                            Phase progress
                            <Info class="size-3 shrink-0 opacity-60" />
                        </p>
                        <template v-if="phaseAdvancement.state === 'progressing' && phaseAdvancement.percent !== null">
                            <p class="mt-1 text-lg font-bold" :class="phaseAdvancement.ready ? 'text-emerald-600' : 'text-amber-600'">
                                {{ phaseAdvancement.percent }}%
                            </p>
                            <p class="text-[10px] text-muted-foreground">
                                ≥{{ phaseAdvancement.target }} — need 70% for {{ phaseLabel(phaseAdvancement.nextPhase) }}
                            </p>
                        </template>
                        <template v-else-if="phaseAdvancement.state === 'final'">
                            <p class="mt-1 text-lg font-bold text-muted-foreground">—</p>
                            <p class="text-[10px] text-muted-foreground">Already in Supervision</p>
                        </template>
                        <template v-else>
                            <p class="mt-1 text-lg font-bold text-muted-foreground">—</p>
                            <p class="text-[10px] text-muted-foreground">Phase not recorded</p>
                        </template>
                    </div>
                </div>

                <!-- Open gap domains -->
                <div v-if="gapDomainEntries.length" class="flex flex-wrap items-center gap-2 text-xs">
                    <span class="font-medium text-muted-foreground">Open gap domains:</span>
                    <span
                        v-for="d in gapDomainEntries"
                        :key="d.domain"
                        class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                        :class="domainClass(d.domain)"
                    >
                        {{ domainLabel(d.domain) }} ({{ d.count }})
                    </span>
                </div>

                <!-- Narrative panels -->
                <div class="grid gap-3 lg:grid-cols-2">
                    <!-- Strengths -->
                    <div class="rounded-md border p-3">
                        <div class="mb-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <Award class="size-3.5" />
                            Strengths
                        </div>
                        <div v-if="strongCategories.length" class="mb-2 flex flex-wrap gap-1">
                            <Badge v-for="c in strongCategories" :key="c.category" variant="success" class="text-[10px]">
                                {{ c.category }} ({{ c.achieved }}/{{ c.evaluated }})
                            </Badge>
                        </div>
                        <ul v-if="strongItems.length" class="space-y-1 text-xs">
                            <li v-for="i in strongItems" :key="i.row.id" class="flex items-center justify-between gap-2">
                                <span class="truncate">
                                    <span class="font-mono text-[10px] text-muted-foreground">{{ i.row.number }}</span>
                                    {{ i.row.title }}
                                </span>
                                <span class="shrink-0 font-semibold text-emerald-600">{{ i.last }}</span>
                            </li>
                        </ul>
                        <p v-else class="text-xs text-muted-foreground">No item has a latest score of 4 or 5 yet.</p>
                    </div>

                    <!-- Needs attention -->
                    <div class="rounded-md border p-3">
                        <div class="mb-2 flex items-center gap-1.5 text-xs font-semibold text-red-700">
                            <Eye class="size-3.5" />
                            Needs attention
                        </div>
                        <ul v-if="needsAttention.length" class="space-y-1 text-xs">
                            <li v-for="i in needsAttention" :key="i.row.id" class="flex items-center justify-between gap-2">
                                <span class="flex items-center gap-1 truncate">
                                    <AlertTriangle v-if="i.row.isCritical" class="size-3 shrink-0 text-orange-500" />
                                    <span class="font-mono text-[10px] text-muted-foreground">{{ i.row.number }}</span>
                                    {{ i.row.title }}
                                </span>
                                <span class="shrink-0 font-semibold text-red-600">{{ i.last }}</span>
                            </li>
                        </ul>
                        <p v-if="notAchieved.length > needsAttention.length" class="mt-1.5 text-[11px] text-muted-foreground">
                            and {{ notAchieved.length - needsAttention.length }} more below 4
                        </p>
                        <p v-else-if="!needsAttention.length" class="text-xs text-muted-foreground">Every evaluated item has a latest score of 4 or 5.</p>
                    </div>

                    <!-- Most improved -->
                    <div class="rounded-md border p-3">
                        <div class="mb-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <ArrowUpRight class="size-3.5" />
                            Most improved
                        </div>
                        <ul v-if="mostImproved.length" class="space-y-1 text-xs">
                            <li v-for="i in mostImproved" :key="i.row.id" class="flex items-center justify-between gap-2">
                                <span class="truncate">
                                    <span class="font-mono text-[10px] text-muted-foreground">{{ i.row.number }}</span>
                                    {{ i.row.title }}
                                </span>
                                <span class="shrink-0 font-semibold text-emerald-600">{{ i.previous }} → {{ i.last }}</span>
                            </li>
                        </ul>
                        <p v-else class="text-xs text-muted-foreground">No item's latest score is higher than the one before it.</p>
                    </div>

                    <!-- Regressed or stuck -->
                    <div class="rounded-md border p-3">
                        <div class="mb-2 flex items-center gap-1.5 text-xs font-semibold text-red-700">
                            <TrendingDown class="size-3.5" />
                            Regressed or stuck
                        </div>
                        <ul v-if="regressedItems.length || stuckItems.length" class="space-y-1 text-xs">
                            <li
                                v-for="i in regressedItems.slice(0, INSIGHT_LIMIT)"
                                :key="'r-' + i.row.id"
                                class="flex items-center justify-between gap-2"
                                :title="`Latest score ${i.last}, down from ${i.previous}`"
                            >
                                <span class="truncate">
                                    <span class="font-mono text-[10px] text-muted-foreground">{{ i.row.number }}</span>
                                    {{ i.row.title }}
                                </span>
                                <span class="shrink-0 font-semibold text-red-600">{{ i.previous }} → {{ i.last }}</span>
                            </li>
                            <li
                                v-for="i in stuckItems.slice(0, Math.max(0, INSIGHT_LIMIT - regressedItems.length))"
                                :key="'g-' + i.row.id"
                                class="flex items-center justify-between gap-2"
                                :title="`Scored ${i.last} the last two times it was evaluated`"
                            >
                                <span class="truncate">
                                    <span class="font-mono text-[10px] text-muted-foreground">{{ i.row.number }}</span>
                                    {{ i.row.title }}
                                </span>
                                <Badge variant="outline" class="shrink-0 text-[9px]">stuck at {{ i.last }}</Badge>
                            </li>
                        </ul>
                        <p v-else class="text-xs text-muted-foreground">No item's latest score is lower than, or stuck at, the one before it.</p>
                    </div>
                </div>
            </Card>

            <EchoActivityCard v-if="echoVisits.length" :visits="echoVisits" />

            <!-- Comparison controls -->
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground print:hidden">
                <p>
                    Toggle sessions off to compare specific rounds — the latest scores and day changes below only include the
                    <span class="font-medium text-foreground">{{ enabledSessionIds.size }} of {{ sessions.length }}</span>
                    sessions still switched on.
                </p>
                <button
                    type="button"
                    class="rounded-md border px-2.5 py-1 font-medium text-foreground hover:bg-muted/50"
                    @click="resetToggles"
                >
                    Reset — include all
                </button>
            </div>

            <ScoreKey />

            <!-- Legend -->
            <div class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span class="font-medium">Legend:</span>
                <span class="flex items-center gap-1" :title="`4 = ${scoreMeaning(4)} | 5 = ${scoreMeaning(5)}`">
                    <span class="inline-block size-4 rounded bg-emerald-100" />
                    Score 4–5 (competent)
                </span>
                <span class="flex items-center gap-1" :title="`3 = ${scoreMeaning(3)}`">
                    <span class="inline-block size-4 rounded bg-amber-100" />
                    Score 3 (developing)
                </span>
                <span class="flex items-center gap-1" :title="`1 = ${scoreMeaning(1)} | 2 = ${scoreMeaning(2)}`">
                    <span class="inline-block size-4 rounded bg-red-100" />
                    Score 1–2 (gap)
                </span>
                <span class="flex items-center gap-1" title="Not observed this visit">
                    <span class="inline-block size-4 rounded bg-muted/40 border" />
                    N/A
                </span>
                <span class="flex items-center gap-1" title="Can't be assessed at the mentee's facility; doesn't count towards competency">
                    <span class="inline-flex size-4 items-center justify-center rounded bg-slate-300 text-[0.6rem] text-slate-900">⊘</span>
                    Not assessable
                </span>
                <span class="flex items-center gap-1">
                    <span class="inline-block size-4 rounded bg-muted/20 border" />
                    Not in session
                </span>
                <span class="flex items-center gap-1 text-orange-500">
                    <AlertTriangle class="size-3" />
                    High-risk item
                </span>
                <span class="flex items-center gap-1 text-red-600">
                    <span class="inline-block size-4 rounded ring-2 ring-inset ring-red-500" />
                    Regressed vs. prior round
                </span>
                <span
                    class="flex items-center gap-1"
                    title="Advanced (grey) competency — not required for Basic Competent status, only for Fully Competent. Still scored and reported, just not part of the 70% phase-advancement threshold."
                >
                    <Badge variant="outline" class="text-[9px]">Adv</Badge>
                    Advanced competency
                </span>
            </div>

            <!-- Heatmap table -->
            <Card class="overflow-hidden print:border-none print:shadow-none">
                <div class="heatmap-scroll overflow-x-auto">
                    <table class="w-full text-left text-xs">
                        <!-- Day + session header rows -->
                        <thead class="border-b">
                            <!-- Day column groups, with item-by-item deltas against earlier latest scores -->
                            <tr class="border-b border-dashed">
                                <th class="sticky left-0 z-10 bg-card"></th>
                                <th
                                    v-for="group in dayColumns"
                                    :key="group.date"
                                    :colspan="group.sessions.length"
                                    class="px-2 py-1.5 text-center text-[10px] font-normal text-muted-foreground"
                                    :class="{ 'opacity-30': group.enabledCount === 0 }"
                                >
                                    <div class="opacity-70">{{ group.date }}</div>
                                    <div v-if="group.enabledCount === 0" class="italic">excluded</div>
                                    <div
                                        v-else-if="group.dayOverDayDelta != null"
                                        class="inline-flex items-center gap-0.5 font-medium"
                                        :class="group.dayOverDayDelta >= 0 ? 'text-emerald-600' : 'text-red-600'"
                                        :title="`Average change on ${group.dayOverDayItems} competenc${group.dayOverDayItems === 1 ? 'y' : 'ies'} re-scored this day, against each one's latest earlier score`"
                                    >
                                        <component :is="group.dayOverDayDelta >= 0 ? TrendingUp : TrendingDown" class="size-3" />
                                        {{ group.dayOverDayDelta >= 0 ? '+' : '' }}{{ group.dayOverDayDelta }}
                                    </div>
                                    <div
                                        v-if="group.sessions.length > 1 && group.intraDayDelta != null"
                                        class="text-[9px] opacity-70"
                                        :title="`Last round against the first, on ${group.intraDayItems} competenc${group.intraDayItems === 1 ? 'y' : 'ies'} scored in both`"
                                    >
                                        within day: {{ group.intraDayDelta >= 0 ? '+' : '' }}{{ group.intraDayDelta }}
                                    </div>
                                </th>
                                <th class="bg-card"></th>
                            </tr>
                            <tr>
                                <th class="sticky left-0 z-10 min-w-64 bg-card px-4 py-3 text-left text-xs font-semibold text-muted-foreground">
                                    Competency Item
                                </th>
                                <th
                                    v-for="s in sessions"
                                    :key="s.id"
                                    class="min-w-16 px-2 py-3 text-center font-medium text-muted-foreground"
                                >
                                    <button
                                        type="button"
                                        class="mx-auto mb-1 flex h-4 w-7 items-center rounded-full transition-colors print:hidden"
                                        :class="enabledSessionIds.has(s.id) ? 'bg-primary' : 'bg-muted'"
                                        :title="enabledSessionIds.has(s.id) ? 'Included in comparison — click to exclude' : 'Excluded — click to include'"
                                        @click="toggleSession(s.id)"
                                    >
                                        <span
                                            class="block size-3 rounded-full bg-white shadow transition-transform"
                                            :class="enabledSessionIds.has(s.id) ? 'translate-x-3.5' : 'translate-x-0.5'"
                                        />
                                    </button>
                                    <div class="text-xs font-semibold" :class="{ 'opacity-40': !enabledSessionIds.has(s.id) }">S{{ s.number }}</div>
                                    <div v-if="s.dayRoundCount > 1" class="text-[10px] font-normal opacity-70">Round {{ s.dayRoundNumber }}</div>
                                </th>
                                <th class="px-3 py-3 text-right text-xs font-medium text-muted-foreground" title="Latest score in the sessions switched on: the score that counts for competency">Latest</th>
                            </tr>
                        </thead>

                        <tbody>
                            <template v-for="group in groupedRows" :key="group.category">
                                <!-- Category separator row -->
                                <tr class="bg-muted/40">
                                    <td
                                        :colspan="sessions.length + 2"
                                        class="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                                    >
                                        {{ group.category }}
                                    </td>
                                </tr>

                                <!-- Item rows -->
                                <tr
                                    v-for="row in group.rows"
                                    :key="row.id"
                                    class="border-t hover:bg-muted/20"
                                >
                                    <!-- Item label (sticky) -->
                                    <td class="sticky left-0 z-10 bg-card px-4 py-2">
                                        <div class="flex items-start gap-1.5">
                                            <span class="shrink-0 font-mono text-[10px] text-muted-foreground">
                                                {{ row.number }}
                                            </span>
                                            <AlertTriangle
                                                v-if="row.isCritical"
                                                class="mt-px size-3 shrink-0 text-orange-500"
                                            />
                                            <span class="line-clamp-2 leading-tight">{{ row.title }}</span>
                                            <Badge
                                                v-if="row.isAdvanced"
                                                variant="outline"
                                                class="ml-auto shrink-0 text-[9px]"
                                                title="Advanced (grey) competency — not required for Basic Competent status, only for Fully Competent. Still scored and reported, just not part of the 70% phase-advancement threshold."
                                            >
                                                Adv
                                            </Badge>
                                        </div>
                                    </td>

                                    <!-- Score cells -->
                                    <td
                                        v-for="(cell, idx) in row.cells"
                                        :key="idx"
                                        class="px-1 py-1 text-center"
                                        :class="{ 'opacity-30': !enabledSessionIds.has(sessions[idx]?.id) }"
                                    >
                                        <span
                                            class="relative inline-flex h-7 w-9 items-center justify-center rounded text-xs font-semibold tabular-nums"
                                            :class="[cellClass(cell), { 'ring-2 ring-inset ring-red-500': row.regressions.has(sessions[idx]?.id) }]"
                                            :title="cellTooltip(row, idx)"
                                        >
                                            {{ cellLabel(cell) }}
                                            <TrendingDown
                                                v-if="row.regressions.has(sessions[idx]?.id)"
                                                class="absolute -right-1.5 -top-1.5 size-3 rounded-full bg-white text-red-600 shadow"
                                            />
                                        </span>
                                    </td>

                                    <!-- Latest entry (of currently-enabled sessions only) -->
                                    <td class="px-3 py-2 text-right tabular-nums">
                                        <span
                                            v-if="rowLatest(row)?.notAssessable"
                                            class="text-muted-foreground"
                                            :title="`Not assessable here: ${NOT_ASSESSABLE_LABELS[rowLatest(row).notAssessable] ?? rowLatest(row).notAssessable}`"
                                        >⊘</span>
                                        <span v-else :class="avgScoreClass(rowLatest(row)?.score)">
                                            {{ rowLatest(row)?.score ?? '—' }}
                                        </span>
                                    </td>
                                </tr>
                            </template>
                        </tbody>
                    </table>
                </div>
            </Card>
        </template>
    </main>
</template>
