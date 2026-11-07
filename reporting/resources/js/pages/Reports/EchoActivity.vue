<script setup>
import ApexChart from '../../components/ui/ApexChart.vue';
import Card from '../../components/ui/Card.vue';
import FilterBar from '../../components/FilterBar.vue';
import MetricCard from '../../components/MetricCard.vue';
import InsightsPanel from '../../components/InsightsPanel.vue';
import TableLink from '../../components/ui/TableLink.vue';
import AppLayout from '../../layouts/AppLayout.vue';
import { Head } from '@inertiajs/vue3';
import { CheckCircle2, HeartPulse, Target, Users } from 'lucide-vue-next';
import { computed } from 'vue';

defineOptions({ layout: AppLayout });

const props = defineProps({
    summary: { type: Object, required: true },
    journeys: { type: Array, default: () => [] },
    byVisitNumber: { type: Array, default: () => [] },
    mentees: { type: Array, default: () => [] },
    districts: { type: Array, default: () => [] },
    facilities: { type: Array, default: () => [] },
    filters: { type: Object, default: () => ({}) },
});

const selects = computed(() => [
    { key: 'district_id', label: 'District', placeholder: 'All districts', options: props.districts.map((d) => ({ value: String(d.id), label: d.name })) },
    { key: 'facility_id', label: 'Facility', placeholder: 'All facilities', options: props.facilities.map((f) => ({ value: String(f.id), label: f.name })) },
    { key: 'mentee_id', label: 'Mentee', placeholder: 'All mentees', options: props.mentees.map((m) => ({ value: String(m.id), label: m.name })) },
]);

const pct = (value) => (value == null ? '—' : `${value}%`);
const accuracyClass = (value) => (value == null ? 'text-muted-foreground' : value >= 80 ? 'text-emerald-600' : value >= 50 ? 'text-amber-600' : 'text-red-600');
const change = (j) => (j.firstAccuracy != null && j.latestAccuracy != null ? Math.round((j.latestAccuracy - j.firstAccuracy) * 10) / 10 : null);
const sessionsUrl = (groupId) => `/journey-sessions?group_id=${encodeURIComponent(groupId)}`;

const chartSeries = computed(() => [
    { name: 'Performed', type: 'column', data: props.byVisitNumber.map((v) => v.performed) },
    { name: 'Correct diagnosis', type: 'column', data: props.byVisitNumber.map((v) => v.correct) },
    { name: 'Accuracy (%)', type: 'line', data: props.byVisitNumber.map((v) => v.accuracy) },
]);

const chartOptions = computed(() => ({
    xaxis: { categories: props.byVisitNumber.map((v) => `Session ${v.sessionNumber}`) },
    yaxis: [
        { title: { text: 'Echocardiograms' }, min: 0, forceNiceScale: true },
        { show: false, seriesName: 'Performed' },
        { opposite: true, min: 0, max: 100, title: { text: 'Accuracy (%)' } },
    ],
    colors: ['#94a3b8', '#10b981', '#0f766e'],
    stroke: { width: [0, 0, 3], curve: 'smooth' },
    markers: { size: [0, 0, 5] },
    dataLabels: { enabled: false },
    legend: { position: 'top' },
}));
</script>

<template>
    <Head title="Echocardiogram Activity" />

    <main class="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        <InsightsPanel
            summary="Echocardiograms performed under supervision during mentorship visits, and how many had a correct final diagnosis."
            :points="[
                'The Echocardiogram tool records two counts each visit: echocardiograms performed under the supervision of the mentor or specialist, and those with a correct final diagnosis.',
                'Accuracy is correct diagnoses as a share of echocardiograms performed. Rising accuracy over visits shows growing diagnostic skill.',
                'The counts are one total per visit. They are information only and never affect competency, which comes from the competency scores.',
                'The chart groups visits by their number in each mentee\'s journey, so mentees who started at different times can be compared.',
            ]"
        />

        <div class="flex flex-col gap-1">
            <h1 class="text-2xl font-semibold tracking-normal">Echocardiogram Activity</h1>
            <p class="text-sm text-muted-foreground">Supervised echocardiograms and diagnostic accuracy, per mentee and across the programme.</p>
        </div>

        <FilterBar :filters="filters" :selects="selects" />

        <section class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Mentees" :value="String(summary.journeys)" :helper="`${summary.visits} visits on the Echocardiogram tool`">
                <template #icon><Users class="size-5" /></template>
            </MetricCard>
            <MetricCard label="Echocardiograms performed" :value="String(summary.performed)" :helper="`Under supervision, across ${summary.visitsRecorded} visits`">
                <template #icon><HeartPulse class="size-5" /></template>
            </MetricCard>
            <MetricCard label="Correct final diagnosis" :value="String(summary.correct)" helper="Supervised by the mentor or specialist">
                <template #icon><CheckCircle2 class="size-5" /></template>
            </MetricCard>
            <MetricCard label="Diagnostic accuracy" :value="pct(summary.accuracy)" helper="Correct diagnoses ÷ performed">
                <template #icon><Target class="size-5" /></template>
            </MetricCard>
        </section>

        <Card v-if="byVisitNumber.length" class="p-4">
            <h2 class="text-base font-semibold">Accuracy by visit</h2>
            <p class="mb-3 text-xs text-muted-foreground">All mentees' counts at each visit in their journey.</p>
            <ApexChart type="line" :series="chartSeries" :options="chartOptions" :height="300" />
        </Card>

        <Card>
            <div class="border-b px-4 py-3">
                <h2 class="text-base font-semibold">By mentee</h2>
                <p class="text-xs text-muted-foreground">Visit by visit: correct diagnoses out of echocardiograms performed.</p>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-left text-sm">
                    <thead class="bg-muted/60 text-xs uppercase text-muted-foreground">
                        <tr>
                            <th class="px-4 py-3 font-medium">Mentee</th>
                            <th class="px-4 py-3 font-medium">Visits</th>
                            <th class="px-4 py-3 font-medium text-right">Performed</th>
                            <th class="px-4 py-3 font-medium text-right">Correct</th>
                            <th class="px-4 py-3 font-medium text-right">Accuracy</th>
                            <th class="px-4 py-3 font-medium text-right">First → latest</th>
                            <th class="px-4 py-3 font-medium text-right"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-if="journeys.length === 0">
                            <td colspan="7" class="px-4 py-8 text-center text-muted-foreground">No Echocardiogram visits match these filters.</td>
                        </tr>
                        <tr v-for="j in journeys" :key="j.groupId" class="border-t border-border align-top">
                            <td class="px-4 py-3">
                                <span class="font-medium">{{ j.mentee }}</span>
                                <span class="block text-xs text-muted-foreground">{{ j.facility ?? '—' }}<template v-if="j.district"> · {{ j.district }}</template></span>
                            </td>
                            <td class="px-4 py-3">
                                <span class="flex flex-wrap gap-1">
                                    <span
                                        v-for="v in j.trend"
                                        :key="v.sessionNumber"
                                        class="rounded-md bg-muted px-1.5 py-0.5 text-xs tabular-nums"
                                        :title="`Session ${v.sessionNumber} · ${v.date}`"
                                    >
                                        <template v-if="v.performed">{{ v.correct ?? 0 }}/{{ v.performed }}</template>
                                        <template v-else>—</template>
                                    </span>
                                </span>
                            </td>
                            <td class="px-4 py-3 text-right tabular-nums">{{ j.performed }}</td>
                            <td class="px-4 py-3 text-right tabular-nums">{{ j.correct }}</td>
                            <td class="px-4 py-3 text-right tabular-nums font-semibold" :class="accuracyClass(j.accuracy)">{{ pct(j.accuracy) }}</td>
                            <td class="px-4 py-3 text-right tabular-nums">
                                {{ pct(j.firstAccuracy) }} → <span :class="accuracyClass(j.latestAccuracy)" class="font-semibold">{{ pct(j.latestAccuracy) }}</span>
                                <span v-if="change(j) != null" class="block text-xs" :class="change(j) >= 0 ? 'text-emerald-600' : 'text-red-600'">
                                    {{ change(j) >= 0 ? '+' : '' }}{{ change(j) }} points
                                </span>
                            </td>
                            <td class="px-4 py-3 text-right">
                                <TableLink :href="sessionsUrl(j.groupId)" tooltip="View this mentee's echo visits">Sessions →</TableLink>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </Card>
    </main>
</template>
