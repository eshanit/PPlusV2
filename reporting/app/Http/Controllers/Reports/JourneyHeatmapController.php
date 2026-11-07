<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\ReportQueryService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class JourneyHeatmapController extends Controller
{
    public function __construct(
        private readonly ReportQueryService $queries,
    ) {}

    public function __invoke(Request $request): Response
    {
        $groupId = $request->input('group_id');

        if (! $groupId) {
            return Inertia::render('Reports/JourneyHeatmap', [
                'journey' => null,
                'sessions' => [],
                'rows' => [],
                'categories' => [],
                'openGapDomainCounts' => [],
                'latestSupervisionLevel' => null,
            ]);
        }

        $journey = $this->queries->getJourneySummaryData($groupId);

        if (! $journey->getGroupId()) {
            abort(404);
        }

        // Sessions ordered by session number. eval_date, session_number is the
        // primary sort key, so same-day sessions are always contiguous here —
        // the frontend groups them into day columns without re-sorting.
        $sessions = DB::table('v_sessions_numbered as vsn')
            ->where('vsn.evaluation_group_id', $groupId)
            ->orderBy('vsn.session_number')
            ->get(['vsn.id', 'vsn.session_number', 'vsn.eval_date', 'vsn.day_round_number', 'vsn.day_round_count', 'vsn.phase']);

        $sessionIds = $sessions->pluck('id');

        // All scores for this journey (including null = N/A)
        $scores = DB::table('v_session_item_scores as sis')
            ->whereIn('sis.session_id', $sessionIds)
            ->get(['sis.session_id', 'sis.item_id', 'sis.mentee_score', 'sis.not_assessable_reason']);

        // score map: item_id → session_id → score|null, plus not-assessable marks
        $scoreMap = [];
        $markMap = [];
        foreach ($scores as $s) {
            $scoreMap[$s->item_id][$s->session_id] = $s->mentee_score;
            if ($s->mentee_score === null && $s->not_assessable_reason !== null) {
                $markMap[$s->item_id][$s->session_id] = $s->not_assessable_reason;
            }
        }

        // All items for this tool, ordered by category then item
        $items = DB::table('evaluation_items as ei')
            ->join('tool_categories as tc', 'tc.id', '=', 'ei.category_id')
            ->where('ei.tool_id', $journey->getToolId())
            ->orderBy('tc.sort_order')
            ->orderBy('ei.sort_order')
            ->select([
                'ei.id',
                'ei.number',
                'ei.title',
                'ei.is_advanced',
                'ei.is_critical',
                'tc.name as category',
                'tc.sort_order as cat_sort',
            ])
            ->get();

        // avgScore is intentionally not computed here — the frontend lets the
        // user toggle sessions in/out of the comparison, so the average is
        // recalculated client-side from these raw cells instead.
        $rows = $items->map(function (object $item) use ($sessions, $scoreMap, $markMap): array {
            $itemScores = $scoreMap[$item->id] ?? [];
            $itemMarks = $markMap[$item->id] ?? [];

            $cells = $sessions->map(function (object $s) use ($itemScores, $itemMarks): array {
                if (! array_key_exists($s->id, $itemScores)) {
                    return ['present' => false, 'score' => null];
                }

                return [
                    'present' => true,
                    'score' => $itemScores[$s->id],
                    'notAssessable' => $itemMarks[$s->id] ?? null,
                ];
            })->all();

            return [
                'id' => $item->id,
                'number' => $item->number,
                'title' => $item->title,
                'isAdvanced' => (bool) $item->is_advanced,
                'isCritical' => (bool) $item->is_critical,
                'category' => $item->category,
                'cells' => $cells,
            ];
        })->all();

        $gaps = $this->queries->getGaps($groupId);

        // Open-gap domains (knowledge, critical reasoning, clinical skills,
        // communication, attitude) — a gap can carry more than one domain, so
        // each is counted separately rather than one-per-gap.
        $openGapDomainCounts = [];
        foreach ($gaps as $gap) {
            if ($gap['isResolved']) {
                continue;
            }
            foreach ($gap['domains'] as $domain) {
                $openGapDomainCounts[$domain] = ($openGapDomainCounts[$domain] ?? 0) + 1;
            }
        }

        // Most recently logged "what level of supervision does this provider
        // require" recommendation, per the tool's gap follow-up section.
        $latestSupervisionLevel = collect($gaps)
            ->filter(fn (array $g): bool => $g['supervisionLevel'] !== null)
            ->sortByDesc('identifiedAt')
            ->first()['supervisionLevel'] ?? null;

        return Inertia::render('Reports/JourneyHeatmap', [
            'journey' => $journey->toArrayForHeatmap(),
            'sessions' => $sessions->map(fn (object $s): array => [
                'id' => $s->id,
                'number' => (int) $s->session_number,
                'date' => $s->eval_date,
                'dayRoundNumber' => (int) $s->day_round_number,
                'dayRoundCount' => (int) $s->day_round_count,
                'phase' => $s->phase,
            ])->all(),
            'rows' => $rows,
            'dayProgress' => $this->queries->getDayProgress($groupId),
            // Group ids are `${menteeId}::${toolSlug}`.
            'echoVisits' => str_ends_with($groupId, '::echo') ? $this->queries->getEchoVisits(['group_id' => $groupId]) : [],
            'openGapDomainCounts' => $openGapDomainCounts,
            'latestSupervisionLevel' => $latestSupervisionLevel,
        ]);
    }
}
