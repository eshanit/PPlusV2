<script setup>
import Card from './ui/Card.vue';
import { HeartPulse } from 'lucide-vue-next';
import { computed } from 'vue';

// Echocardiogram activity for one journey: the two per-visit counts the echo
// tool records. Shown on echo journeys only; the counts never affect competency.
const props = defineProps({
    visits: { type: Array, required: true },
});

const recorded = computed(() => props.visits.filter((v) => v.performed !== null && v.performed > 0));
const performed = computed(() => recorded.value.reduce((sum, v) => sum + v.performed, 0));
const correct = computed(() => recorded.value.reduce((sum, v) => sum + (v.correct ?? 0), 0));
const accuracy = computed(() => (performed.value > 0 ? Math.round((correct.value / performed.value) * 1000) / 10 : null));
const firstVisit = computed(() => recorded.value[0] ?? null);
const latestVisit = computed(() => recorded.value[recorded.value.length - 1] ?? null);

const barWidth = (v) => `${v.performed > 0 ? Math.round(((v.correct ?? 0) / v.performed) * 100) : 0}%`;
</script>

<template>
    <Card class="p-4">
        <div class="mb-3 flex items-start justify-between gap-3">
            <div>
                <h2 class="flex items-center gap-1.5 text-base font-semibold">
                    <HeartPulse class="size-4 text-primary" />
                    Echocardiogram activity
                </h2>
                <p class="text-xs text-muted-foreground">
                    Echocardiograms performed under supervision each visit, and how many had a correct final diagnosis. These counts don't affect competency.
                </p>
            </div>
            <a href="/echo-activity" class="shrink-0 text-xs font-medium text-teal-600 hover:underline">All echo activity →</a>
        </div>

        <p v-if="recorded.length === 0" class="text-sm text-muted-foreground">No echocardiogram counts recorded yet.</p>

        <template v-else>
            <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                    <p class="text-2xl font-semibold tabular-nums">{{ performed }}</p>
                    <p class="text-xs text-muted-foreground">Performed</p>
                </div>
                <div>
                    <p class="text-2xl font-semibold tabular-nums">{{ correct }}</p>
                    <p class="text-xs text-muted-foreground">Correct diagnosis</p>
                </div>
                <div>
                    <p class="text-2xl font-semibold tabular-nums">{{ accuracy != null ? `${accuracy}%` : '—' }}</p>
                    <p class="text-xs text-muted-foreground">Accuracy overall</p>
                </div>
                <div>
                    <p class="text-2xl font-semibold tabular-nums">
                        {{ firstVisit.correct }}/{{ firstVisit.performed }} → {{ latestVisit.correct }}/{{ latestVisit.performed }}
                    </p>
                    <p class="text-xs text-muted-foreground">First visit → latest</p>
                </div>
            </div>

            <ul class="space-y-1.5">
                <li v-for="v in visits" :key="v.sessionNumber" class="grid grid-cols-[6rem_1fr_7rem] items-center gap-3 text-xs">
                    <span class="text-muted-foreground">Session {{ v.sessionNumber }}</span>
                    <span class="h-2 overflow-hidden rounded-full bg-muted">
                        <span class="block h-full rounded-full bg-emerald-500" :style="{ width: v.performed ? barWidth(v) : '0%' }" />
                    </span>
                    <span class="text-right tabular-nums">
                        <template v-if="v.performed">{{ v.correct ?? 0 }} of {{ v.performed }} · {{ v.accuracy }}%</template>
                        <template v-else-if="v.performed === 0">None performed</template>
                        <template v-else>Not recorded</template>
                    </span>
                </li>
            </ul>
        </template>
    </Card>
</template>
