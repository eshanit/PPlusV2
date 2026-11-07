<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * v_day_progress: the day-to-day delta now compares each item's latest score
 * that day against its latest score on any earlier day (client decision,
 * 2026-11-07: latest scores, not averages). Previously it compared the day's
 * first round against the previous day's last round, which missed items
 * re-scored after a gap of more than one visit. The journey heatmap uses the
 * same comparison. Everything else in the view is unchanged.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement($this->view(<<<'SQL'
            -- Each item's latest score per day: the last round that day that scored it.
            day_latest AS (
                SELECT evaluation_group_id, eval_date, item_id, mentee_score
                FROM (
                    SELECT
                        rs.*,
                        ROW_NUMBER() OVER (
                            PARTITION BY rs.evaluation_group_id, rs.eval_date, rs.item_id
                            ORDER BY rs.day_round_number DESC
                        ) AS rn
                    FROM round_scores rs
                ) ranked
                WHERE rn = 1
            ),
            -- Day to day: each item's latest score that day vs its latest score on an earlier day.
            cross_day AS (
                SELECT
                    evaluation_group_id,
                    eval_date,
                    ROUND(AVG(prev_score), 2) AS prev_day_last_round_avg,
                    -- Scores are unsigned, so a fall would overflow without the casts.
                    ROUND(AVG(CAST(mentee_score AS SIGNED) - CAST(prev_score AS SIGNED)), 2) AS day_over_day_delta,
                    COUNT(*) AS day_over_day_items
                FROM (
                    SELECT
                        dl.*,
                        LAG(dl.mentee_score) OVER (
                            PARTITION BY dl.evaluation_group_id, dl.item_id
                            ORDER BY dl.eval_date
                        ) AS prev_score
                    FROM day_latest dl
                ) paired
                WHERE prev_score IS NOT NULL
                GROUP BY evaluation_group_id, eval_date
            )
            SQL));
    }

    public function down(): void
    {
        DB::statement($this->view(<<<'SQL'
            -- Day to day: this day's first round vs the previous day's last round, on items scored in both.
            cross_day AS (
                SELECT
                    ds.evaluation_group_id,
                    ds.eval_date,
                    ROUND(AVG(prev.mentee_score), 2) AS prev_day_last_round_avg,
                    ROUND(AVG(cur.mentee_score) - AVG(prev.mentee_score), 2) AS day_over_day_delta,
                    COUNT(*) AS day_over_day_items
                FROM day_sequence ds
                JOIN round_scores cur
                    ON cur.evaluation_group_id = ds.evaluation_group_id
                    AND cur.eval_date = ds.eval_date
                    AND cur.day_round_number = 1
                JOIN round_scores prev
                    ON prev.evaluation_group_id = ds.evaluation_group_id
                    AND prev.eval_date = ds.prev_eval_date
                    AND prev.day_round_number = prev.day_round_count
                    AND prev.item_id = cur.item_id
                GROUP BY ds.evaluation_group_id, ds.eval_date
            )
            SQL));
    }

    /** The view as defined in 2026_10_23_000001, with the given cross_day CTE(s). */
    private function view(string $crossDay): string
    {
        return <<<SQL
            CREATE OR REPLACE VIEW v_day_progress AS
            WITH rounds AS (
                SELECT
                    es.evaluation_group_id,
                    es.tool_id,
                    es.mentee_id,
                    es.district_id,
                    es.facility_id,
                    es.eval_date,
                    es.id AS session_id,
                    es.day_round,
                    es.created_at AS session_created_at,
                    sis.round_index
                FROM evaluation_sessions es
                JOIN session_item_scores sis ON sis.session_id = es.id
                JOIN evaluation_items ei ON ei.id = sis.item_id AND ei.tool_id = es.tool_id
                GROUP BY
                    es.evaluation_group_id, es.tool_id, es.mentee_id,
                    es.district_id, es.facility_id, es.eval_date,
                    es.id, es.day_round, es.created_at, sis.round_index
            ),
            numbered_rounds AS (
                SELECT
                    r.*,
                    ROW_NUMBER() OVER (
                        PARTITION BY r.evaluation_group_id, r.eval_date
                        ORDER BY COALESCE(r.day_round, 999999), r.session_created_at, r.round_index
                    ) AS day_round_number,
                    COUNT(*) OVER (
                        PARTITION BY r.evaluation_group_id, r.eval_date
                    ) AS day_round_count
                FROM rounds r
            ),
            round_scores AS (
                SELECT
                    nr.evaluation_group_id,
                    nr.eval_date,
                    nr.day_round_number,
                    nr.day_round_count,
                    sis.item_id,
                    sis.mentee_score
                FROM numbered_rounds nr
                JOIN session_item_scores sis
                    ON sis.session_id = nr.session_id AND sis.round_index = nr.round_index
                JOIN evaluation_items ei ON ei.id = sis.item_id AND ei.tool_id = nr.tool_id
                WHERE sis.mentee_score IS NOT NULL
            ),
            days AS (
                SELECT
                    nr.evaluation_group_id,
                    nr.tool_id,
                    nr.mentee_id,
                    nr.district_id,
                    nr.facility_id,
                    nr.eval_date,
                    MAX(nr.day_round_count) AS rounds_that_day
                FROM numbered_rounds nr
                GROUP BY nr.evaluation_group_id, nr.tool_id, nr.mentee_id, nr.district_id, nr.facility_id, nr.eval_date
            ),
            day_scores AS (
                SELECT evaluation_group_id, eval_date, ROUND(AVG(mentee_score), 2) AS day_avg_score
                FROM round_scores
                GROUP BY evaluation_group_id, eval_date
            ),
            day_sequence AS (
                SELECT
                    d.*,
                    LAG(d.eval_date) OVER (PARTITION BY d.evaluation_group_id ORDER BY d.eval_date) AS prev_eval_date
                FROM days d
            ),
            -- Within a day: first round vs last round, on items scored in both.
            intra_day AS (
                SELECT
                    f.evaluation_group_id,
                    f.eval_date,
                    ROUND(AVG(f.mentee_score), 2) AS first_round_avg,
                    ROUND(AVG(l.mentee_score), 2) AS last_round_avg,
                    COUNT(*) AS intra_day_items
                FROM round_scores f
                JOIN round_scores l
                    ON l.evaluation_group_id = f.evaluation_group_id
                    AND l.eval_date = f.eval_date
                    AND l.item_id = f.item_id
                    AND l.day_round_number = l.day_round_count
                WHERE f.day_round_number = 1 AND f.day_round_count > 1
                GROUP BY f.evaluation_group_id, f.eval_date
            ),
            {$crossDay}
            SELECT
                ds.evaluation_group_id,
                ds.tool_id,
                ds.mentee_id,
                ds.district_id,
                ds.facility_id,
                ds.eval_date,
                ds.rounds_that_day,
                sc.day_avg_score,
                CASE WHEN ds.rounds_that_day > 1 THEN idy.first_round_avg ELSE sc.day_avg_score END AS first_round_avg,
                CASE WHEN ds.rounds_that_day > 1 THEN idy.last_round_avg ELSE sc.day_avg_score END AS last_round_avg,
                CASE
                    WHEN ds.rounds_that_day > 1 THEN ROUND(idy.last_round_avg - idy.first_round_avg, 2)
                    ELSE 0
                END AS intra_day_delta,
                COALESCE(idy.intra_day_items, 0) AS intra_day_items,
                ds.prev_eval_date,
                cd.prev_day_last_round_avg,
                cd.day_over_day_delta,
                COALESCE(cd.day_over_day_items, 0) AS day_over_day_items
            FROM day_sequence ds
            LEFT JOIN day_scores sc ON sc.evaluation_group_id = ds.evaluation_group_id AND sc.eval_date = ds.eval_date
            LEFT JOIN intra_day idy ON idy.evaluation_group_id = ds.evaluation_group_id AND idy.eval_date = ds.eval_date
            LEFT JOIN cross_day cd ON cd.evaluation_group_id = ds.evaluation_group_id AND cd.eval_date = ds.eval_date
            SQL;
    }
};
