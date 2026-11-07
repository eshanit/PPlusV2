<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\ReportScopeService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class EvaluatorActivityController extends Controller
{
    public function __construct(private readonly ReportScopeService $scope) {}

    private function scopedDistricts(): array
    {
        $user = auth()->user();
        if ($user && ! $user->isAdmin() && ! $user->isEvaluator() && $user->district_id) {
            return [];
        }

        return DB::table('districts')->orderBy('name')->get(['id', 'name'])
            ->map(fn ($d) => ['id' => $d->id, 'name' => $d->name])->all(); // UUIDs, not integers
    }

    public function __invoke(Request $request): Response
    {
        $month = $request->input('month');
        $districtId = $request->input('district_id');

        $rows = DB::table('evaluation_sessions as es')
            ->join('users as evaluators', 'evaluators.id', '=', 'es.evaluator_id')
            ->join('tools', 'tools.id', '=', 'es.tool_id')
            ->leftJoin('v_session_averages as sa', 'sa.session_id', '=', 'es.id')
            ->whereRaw(...$this->scope->scope('es'))
            ->where('tools.slug', '!=', 'counselling')
            ->when($month, fn ($q) => $q->whereRaw('DATE_FORMAT(es.eval_date, "%Y-%m") = ?', [$month]))
            ->when($districtId, fn ($q) => $q->where('es.district_id', $districtId))
            ->selectRaw('es.evaluator_id')
            ->selectRaw('CONCAT(evaluators.firstname, " ", evaluators.lastname) as evaluator_name')
            ->selectRaw('COUNT(DISTINCT es.id) as session_count')
            ->selectRaw('COUNT(DISTINCT es.evaluation_group_id) as mentee_count')
            ->selectRaw('COUNT(DISTINCT es.tool_id) as tool_count')
            // Weighted by items scored: the average of every item score given, so a
            // one-item session doesn't count as much as a 30-item one.
            ->selectRaw('ROUND(SUM(sa.avg_mentee_score * (sa.scored_items - sa.na_items)) / NULLIF(SUM(sa.scored_items - sa.na_items), 0), 2) as avg_score')
            ->selectRaw('COALESCE(SUM(sa.scored_items - sa.na_items), 0) as items_scored')
            ->groupBy('es.evaluator_id', 'evaluators.firstname', 'evaluators.lastname')
            ->orderByDesc('session_count')
            ->get()
            ->map(fn (object $r): array => [
                'evaluatorId' => $r->evaluator_id,
                'name' => $r->evaluator_name,
                'sessions' => (int) $r->session_count,
                'mentees' => (int) $r->mentee_count,
                'tools' => (int) $r->tool_count,
                'avgScore' => $r->avg_score !== null ? round((float) $r->avg_score, 2) : null,
                'itemsScored' => (int) $r->items_scored,
            ])
            ->all();

        $availableMonths = DB::table('evaluation_sessions as es')
            ->whereRaw(...$this->scope->scope('es'))
            ->selectRaw('DATE_FORMAT(es.eval_date, "%Y-%m") as month')
            ->groupByRaw('DATE_FORMAT(es.eval_date, "%Y-%m")')
            ->orderByRaw('DATE_FORMAT(es.eval_date, "%Y-%m") DESC')
            ->pluck('month')
            ->all();

        return Inertia::render('Reports/EvaluatorActivity', [
            'rows' => $rows,
            'availableMonths' => $availableMonths,
            'districts' => $this->scopedDistricts(),
            'filters' => ['month' => $month, 'district_id' => $districtId],
        ]);
    }
}
