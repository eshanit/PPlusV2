<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\District;
use App\Models\Facility;
use App\Models\JourneySummary;
use App\Models\Tool;
use App\Services\ReportScopeService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class JourneyStatusController extends Controller
{
    public function __construct(private readonly ReportScopeService $scope) {}

    public function __invoke(Request $request): Response
    {
        $query = JourneySummary::query()
            // Pull in the round of the latest session so the list can show
            // "Round N" alongside the last-session date, same as elsewhere.
            // v_sessions_numbered also has tool_id/district_id/facility_id
            // (from evaluation_sessions), so every filter below must stay
            // qualified with the v_journey_summary. prefix post-join.
            ->leftJoin('v_sessions_numbered as vsn', 'vsn.id', '=', 'v_journey_summary.latest_session_id')
            ->whereRaw(...$this->scope->scope('v_journey_summary'))
            ->when($request->tool_id, fn ($q) => $q->where('v_journey_summary.tool_id', $request->tool_id))
            ->when($request->mentee_id, fn ($q) => $q->where('v_journey_summary.mentee_id', $request->mentee_id))
            ->when($request->district_id, fn ($q) => $q->where('v_journey_summary.district_id', $request->district_id))
            ->when($request->facility_id, fn ($q) => $q->where('v_journey_summary.facility_id', $request->facility_id))
            // 'competent' means Basic Competent or better, as the dashboard counts it.
            ->when($request->status === 'competent', fn ($q) => $q->whereIn('v_journey_summary.competency_status', ['basic_competent', 'fully_competent']))
            ->when($request->status && $request->status !== 'competent', fn ($q) => $q->where('v_journey_summary.competency_status', $request->status))
            ->orderBy('v_journey_summary.latest_session_date', 'desc')
            ->select(['v_journey_summary.*', 'vsn.day_round_number']);

        $paginator = $query->paginate(25)->withQueryString();
        $journeys = $paginator->map(fn (JourneySummary $j): array => [
            'evaluationGroupId' => $j->evaluation_group_id,
            'latestSessionId' => $j->latest_session_id,
            'mentee' => trim("{$j->mentee_firstname} {$j->mentee_lastname}"),
            'tool' => $j->tool_label,
            'district' => $j->district_name,
            'facility' => $j->facility_name,
            'totalSessions' => $j->total_sessions,
            'latestAvgScore' => $j->latest_avg_score,
            'currentAvgScore' => $j->current_avg_score,
            'requiredAchieved' => $j->required_achieved,
            'requiredItems' => $j->required_items,
            'notAssessable' => (int) ($j->not_assessable_items ?? 0),
            'status' => $j->competency_status,
            'sessionsToBasic' => $j->sessions_to_basic_competence,
            'daysToBasic' => $j->days_to_basic_competence,
            'latestSessionDate' => $j->latest_session_date?->toDateString(),
            'latestSessionRound' => $j->day_round_number !== null ? (int) $j->day_round_number : null,
            'openGaps' => $j->open_gaps,
        ]);

        $districtsQuery = District::orderBy('name');
        $facilitiesQuery = Facility::orderBy('name');
        $user = auth()->user();
        if ($user && ! $user->isAdmin() && ! $user->isEvaluator() && $user->district_id) {
            $districtsQuery->where('id', $user->district_id);
            $facilitiesQuery->where('district_id', $user->district_id);
        }

        return Inertia::render('Reports/JourneyStatus', [
            'journeys' => $journeys,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'from' => $paginator->firstItem(),
                'to' => $paginator->lastItem(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'links' => $paginator->linkCollection()->toArray(),
            ],
            'tools' => Tool::where('slug', '!=', 'counselling')
                ->orderBy('sort_order')
                ->get(['id', 'label']),
            'districts' => $districtsQuery->get(['id', 'name']),
            'facilities' => $facilitiesQuery->get(['id', 'name']),
            'menteeOptions' => $this->scope->menteeOptions(),
            'filters' => $request->only(['tool_id', 'mentee_id', 'district_id', 'facility_id', 'status']),
        ]);
    }
}
