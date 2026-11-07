<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\District;
use App\Models\Facility;
use App\Services\ReportQueryService;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Echocardiogram activity (Pro): the two per-visit counts the echo tool records
 * alongside its competency scores — echocardiograms performed under supervision,
 * and those with a correct final diagnosis. They show diagnostic accuracy over
 * time and never affect competency.
 */
class EchoActivityController extends Controller
{
    public function __construct(private readonly ReportQueryService $queries) {}

    public function __invoke(Request $request): Response
    {
        $filters = [
            'district_id' => $request->input('district_id'),
            'facility_id' => $request->input('facility_id'),
            'mentee_id' => $request->input('mentee_id'),
        ];
        $visits = collect($this->queries->getEchoVisits($filters));
        $recorded = $visits->whereNotNull('performed');

        $journeys = $visits->groupBy('groupId')->map(function (Collection $rows): array {
            $first = $rows->first();
            $withCounts = $rows->filter(fn (array $v) => $v['performed'] !== null && $v['performed'] > 0);
            $performed = $rows->sum('performed');
            $correct = $rows->sum('correct');

            return [
                'groupId' => $first['groupId'],
                'mentee' => $first['mentee'],
                'facility' => $first['facility'],
                'district' => $first['district'],
                'visits' => $rows->count(),
                'performed' => $performed,
                'correct' => $correct,
                'accuracy' => ReportQueryService::echoAccuracy($correct, $performed),
                'firstAccuracy' => $withCounts->first()['accuracy'] ?? null,
                'latestAccuracy' => $withCounts->last()['accuracy'] ?? null,
                'lastVisit' => $rows->last()['date'],
                'trend' => $rows->map(fn (array $v) => [
                    'sessionNumber' => $v['sessionNumber'],
                    'date' => $v['date'],
                    'performed' => $v['performed'],
                    'correct' => $v['correct'],
                    'accuracy' => $v['accuracy'],
                ])->values()->all(),
            ];
        })->sortBy('mentee')->values();

        // Programme-wide accuracy at each visit number, so the cohort's learning
        // curve shows even though mentees started at different times.
        $byVisitNumber = $recorded->groupBy('sessionNumber')->map(fn (Collection $rows, $number): array => [
            'sessionNumber' => (int) $number,
            'journeys' => $rows->count(),
            'performed' => $rows->sum('performed'),
            'correct' => $rows->sum('correct'),
            'accuracy' => ReportQueryService::echoAccuracy($rows->sum('correct'), $rows->sum('performed')),
        ])->sortKeys()->values();

        [$districts, $facilities] = $this->scopedDropdowns();

        return Inertia::render('Reports/EchoActivity', [
            'summary' => [
                'journeys' => $journeys->count(),
                'visits' => $visits->count(),
                'visitsRecorded' => $recorded->count(),
                'performed' => $recorded->sum('performed'),
                'correct' => $recorded->sum('correct'),
                'accuracy' => ReportQueryService::echoAccuracy($recorded->sum('correct'), $recorded->sum('performed')),
            ],
            'journeys' => $journeys->all(),
            'byVisitNumber' => $byVisitNumber->all(),
            'mentees' => $visits->unique('menteeId')->sortBy('mentee')->map(fn (array $v) => ['id' => $v['menteeId'], 'name' => $v['mentee']])->values()->all(),
            'districts' => $districts,
            'facilities' => $facilities,
            'filters' => $filters,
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
