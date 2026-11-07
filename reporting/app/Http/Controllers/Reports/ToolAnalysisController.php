<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\District;
use App\Models\Facility;
use App\Models\Tool;
use App\Services\ReportScopeService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class ToolAnalysisController extends Controller
{
    public function __construct(private readonly ReportScopeService $scope) {}

    public function __invoke(Request $request): Response
    {
        $toolId = $request->input('tool_id');
        $districtId = $request->input('district_id');
        $facilityId = $request->input('facility_id');

        $selectedTool = $toolId
            ? Tool::where('id', $toolId)->first(['id', 'slug', 'label'])
            : null;

        $items = [];
        $summary = null;

        if ($selectedTool) {
            // Scores are each journey's latest score per item (the competency
            // rule), so an item counts as achieved for a journey once its most
            // recent score is 4 or 5, however low its earlier scores were.
            $latest = DB::table('v_latest_item_scores as ls')
                ->where('ls.tool_id', $toolId)
                ->whereRaw(...$this->scope->scope('ls'))
                ->when($districtId, fn ($q) => $q->where('ls.district_id', $districtId))
                ->when($facilityId, fn ($q) => $q->where('ls.facility_id', $facilityId))
                ->select(['ls.item_id', 'ls.mentee_score']);

            // N/A is about attempts, not standing, so it still counts every session.
            $attempts = DB::table('v_session_item_scores as sis')
                ->join('evaluation_sessions as es', 'es.id', '=', 'sis.session_id')
                ->where('es.tool_id', $toolId)
                ->whereRaw(...$this->scope->scope('es'))
                ->when($districtId, fn ($q) => $q->where('es.district_id', $districtId))
                ->when($facilityId, fn ($q) => $q->where('es.facility_id', $facilityId))
                ->groupBy('sis.item_id')
                ->selectRaw('sis.item_id, COUNT(*) as attempts, COUNT(*) - COUNT(sis.mentee_score) as na')
                ->get()
                ->keyBy('item_id');

            $rows = DB::table('evaluation_items as ei')
                ->leftJoin('tool_categories as tc', 'tc.id', '=', 'ei.category_id')
                ->leftJoinSub($latest, 'sis', 'sis.item_id', '=', 'ei.id')
                ->where('ei.tool_id', $toolId)
                ->select([
                    'ei.id',
                    'ei.slug',
                    'ei.number',
                    'ei.title',
                    'ei.is_advanced',
                    'ei.sort_order',
                    'tc.name as category',
                    'tc.sort_order as cat_sort',
                ])
                ->selectRaw('COUNT(sis.mentee_score) as times_scored')
                ->selectRaw('ROUND(AVG(sis.mentee_score), 2) as avg_score')
                ->selectRaw('SUM(CASE WHEN sis.mentee_score >= 4 THEN 1 ELSE 0 END) as count_competent')
                ->selectRaw('SUM(CASE WHEN sis.mentee_score = 1 THEN 1 ELSE 0 END) as count_1')
                ->selectRaw('SUM(CASE WHEN sis.mentee_score = 2 THEN 1 ELSE 0 END) as count_2')
                ->selectRaw('SUM(CASE WHEN sis.mentee_score = 3 THEN 1 ELSE 0 END) as count_3')
                ->selectRaw('SUM(CASE WHEN sis.mentee_score = 4 THEN 1 ELSE 0 END) as count_4')
                ->selectRaw('SUM(CASE WHEN sis.mentee_score = 5 THEN 1 ELSE 0 END) as count_5')
                ->groupBy('ei.id', 'ei.slug', 'ei.number', 'ei.title', 'ei.is_advanced', 'ei.sort_order', 'tc.name', 'tc.sort_order')
                ->orderBy('tc.sort_order')
                ->orderBy('ei.sort_order')
                ->get();

            $items = $rows->map(fn (object $row): array => [
                'id' => $row->id,
                'slug' => $row->slug,
                'number' => $row->number,
                'title' => $row->title,
                'isAdvanced' => (bool) $row->is_advanced,
                'category' => $row->category ?? 'Uncategorised',
                'timesScored' => (int) $row->times_scored,
                'avgScore' => $row->avg_score !== null ? (float) $row->avg_score : null,
                'countCompetent' => (int) $row->count_competent,
                'countNa' => (int) ($attempts[$row->id]->na ?? 0),
                'attempts' => (int) ($attempts[$row->id]->attempts ?? 0),
                'pctCompetent' => (int) $row->times_scored > 0
                    ? round(((int) $row->count_competent / (int) $row->times_scored) * 100, 1)
                    : null,
                // Raw score breakdown — the average alone hides whether
                // a low score is a tight cluster or a wide, bimodal spread.
                'scoreCounts' => [
                    1 => (int) $row->count_1,
                    2 => (int) $row->count_2,
                    3 => (int) $row->count_3,
                    4 => (int) $row->count_4,
                    5 => (int) $row->count_5,
                ],
            ])->all();

            $scored = collect($items)->filter(fn ($i) => $i['avgScore'] !== null);

            // Advanced (grey) items aren't required for competency, so
            // "% at competency" is basic-only — matching basic_competent,
            // the phase-advancement rule, and the same fix already made on
            // Score Distribution. Advanced performance is reported
            // separately rather than dropped.
            $basicScored = $scored->filter(fn ($i) => ! $i['isAdvanced']);
            $advancedScored = $scored->filter(fn ($i) => $i['isAdvanced']);

            // Share of journey × item latest scores at 4 or 5: how much of what
            // has been evaluated is achieved right now.
            $achievedPct = fn ($items) => $items->sum('timesScored') > 0
                ? round($items->sum('countCompetent') / $items->sum('timesScored') * 100, 1)
                : null;

            $summary = [
                'avgScore' => $scored->isNotEmpty() ? round($scored->avg('avgScore'), 2) : null,
                'pctAtCompetency' => $achievedPct($basicScored),
                'pctAdvancedAtCompetency' => $achievedPct($advancedScored),
                'advancedScoredCount' => $advancedScored->count(),
                'itemsBelowThreshold' => $scored->filter(fn ($i) => $i['avgScore'] < 3.0)->count(),
                'totalItems' => count($items),
                'scoredItems' => $scored->count(),
            ];
        }

        [$districts, $facilities] = $this->scopedDropdowns();

        return Inertia::render('Reports/ToolAnalysis', [
            'tools' => Tool::where('slug', '!=', 'counselling')->orderBy('sort_order')->get(['id', 'label']),
            'districts' => $districts,
            'facilities' => $facilities,
            'filters' => $request->only(['tool_id', 'district_id', 'facility_id']),
            'selectedTool' => $selectedTool
                ? ['id' => $selectedTool->id, 'slug' => $selectedTool->slug, 'label' => $selectedTool->label]
                : null,
            'summary' => $summary,
            'items' => $items,
        ]);
    }

    /**
     * @return array{0: array<int, array<string, mixed>>, 1: array<int, array<string, mixed>>}
     */
    private function scopedDropdowns(): array
    {
        $user = auth()->user();
        $dq = District::orderBy('name');
        $fq = Facility::orderBy('name');

        if ($user && ! $user->isAdmin() && ! $user->isEvaluator() && $user->district_id) {
            $dq->where('id', $user->district_id);
            $fq->where('district_id', $user->district_id);
        }

        return [
            $dq->get(['id', 'name'])->map(fn ($d) => ['id' => $d->id, 'name' => $d->name])->all(),
            $fq->get(['id', 'name'])->map(fn ($f) => ['id' => $f->id, 'name' => $f->name])->all(),
        ];
    }
}
