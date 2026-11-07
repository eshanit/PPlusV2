<script setup>
import { ChevronRight } from 'lucide-vue-next';
import { ref } from 'vue';
import { MENTEE_MEANINGS, MENTOR_MEANINGS } from '../scoreMeanings';

// The paper tool's scoring legend: one score, with its Mentee and Mentor meanings.
const open = ref(false);
const SCORE_CLASS = {
    1: 'bg-red-100 text-red-700',
    2: 'bg-red-50 text-red-600',
    3: 'bg-amber-100 text-amber-700',
    4: 'bg-emerald-100 text-emerald-700',
    5: 'bg-emerald-200 text-emerald-800',
};
</script>

<template>
    <div class="rounded-lg border bg-card text-sm print:hidden">
        <button
            type="button"
            class="flex w-full items-center gap-1.5 px-4 py-2.5 text-left font-medium"
            :aria-expanded="open"
            @click="open = !open"
        >
            <ChevronRight class="size-4 text-muted-foreground transition-transform" :class="open ? 'rotate-90' : ''" />
            Scoring key
            <span class="font-normal text-muted-foreground">— what each score means for the mentee and the mentor</span>
        </button>
        <table v-if="open" class="w-full border-t text-left">
            <thead class="bg-muted/60 text-xs uppercase text-muted-foreground">
                <tr>
                    <th class="px-4 py-2 font-medium">Score</th>
                    <th class="px-4 py-2 font-medium">Mentee</th>
                    <th class="px-4 py-2 font-medium">Mentor</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="score in [1, 2, 3, 4, 5]" :key="score" class="border-t">
                    <td class="px-4 py-2">
                        <span class="inline-flex size-7 items-center justify-center rounded font-semibold" :class="SCORE_CLASS[score]">{{ score }}</span>
                    </td>
                    <td class="px-4 py-2">{{ MENTEE_MEANINGS[score] }}</td>
                    <td class="px-4 py-2 italic text-muted-foreground">"{{ MENTOR_MEANINGS[score] }}"</td>
                </tr>
            </tbody>
        </table>
        <p v-if="open" class="border-t px-4 py-2 text-xs text-muted-foreground">
            One score is recorded. Scores of 4 or 5 count as achieved. N/A means not observed at that visit and never replaces an earlier score.
        </p>
    </div>
</template>
