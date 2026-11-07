<script setup>
import Button from '../components/ui/Button.vue';
import { Link, usePage } from '@inertiajs/vue3';
import {
    Activity,
    Ban,
    BarChart2,
    BarChart3,
    ChevronRight,
    ClipboardList,
    Clock,
    FileSpreadsheet,
    Flame,
    Gauge,
    HeartPulse,
    LayoutDashboard,
    ListChecks,
    LogOut,
    PieChart,
    Settings,
    ShieldAlert,
    Target,
    TrendingUp,
    UserCheck,
    Users,
    X,
} from 'lucide-vue-next';
import { ref, computed } from 'vue';

const page = usePage();
const mobileOpen = ref(false);

const auth = page.props.auth;

const sections = computed(() => {
    const s = [
        {
            label: 'Overview',
            items: [
                { href: '/', label: 'Dashboard', icon: LayoutDashboard },
                { href: '/exports', label: 'Exports', icon: FileSpreadsheet },
            ],
        },
        {
            label: 'Journey Reports',
            items: [
                { href: '/journey-status', label: 'Journey Status', icon: Target },
                { href: '/competency-coverage', label: 'Competency Coverage', icon: ListChecks },
                { href: '/not-assessable', label: 'Not Assessable', icon: Ban },
                { href: '/echo-activity', label: 'Echo Activity', icon: HeartPulse, pro: true },
                { href: '/tool-analysis', label: 'Tool Analysis', icon: BarChart2 },
                { href: '/tool-score-distribution', label: 'Score Distribution', icon: PieChart },
                { href: '/hot-spots', label: 'Hot Spots', icon: Flame, pro: true },
                { href: '/struggling-mentees', label: 'Struggling Mentees', icon: Users },
                { href: '/low-score-watchlist', label: 'Low-Score Watchlist', icon: Activity, pro: true },
                { href: '/gap-overview', label: 'Gap Overview', icon: ClipboardList },
            ],
        },
        {
            label: 'Safety',
            items: [
                { href: '/high-risk-alerts', label: 'High-Risk Alerts', icon: ShieldAlert, pro: true },
            ],
        },
        {
            label: 'Trend Analysis',
            items: [
                { href: '/needs-attention', label: 'Needs Attention', icon: Clock, pro: true },
                { href: '/score-trajectory', label: 'Score Trajectory', icon: TrendingUp },
                { href: '/time-to-competence', label: 'Time to Competence', icon: Gauge, pro: true },
                { href: '/cohort-progress', label: 'Cohort Progress', icon: BarChart3 },
            ],
        },
        {
            label: 'Evaluators',
            items: [
                { href: '/evaluator-activity', label: 'Evaluator Activity', icon: UserCheck },
            ],
        },
    ];

    if (auth?.user?.is_admin) {
        s.push({
            label: 'Admin',
            items: [
                { href: '/gaps', label: 'Gap Manager', icon: Settings, pro: true },
            ],
        });
    }

    return s;
});

function isActive(href) {
    if (href === '/') return page.url === '/' || page.url === '/dashboard';
    return page.url.startsWith(href);
}

function closeMobile() {
    mobileOpen.value = false;
}

function logout() {
    document.getElementById('logout-form').submit();
}
</script>

<template>
    <div class="flex min-h-screen">
        <aside class="fixed inset-y-0 left-0 z-50 flex w-56 flex-col border-r bg-card lg:static print:hidden">
            <div class="flex h-14 items-center justify-between gap-2 border-b px-4">
                <div class="flex items-center gap-2">
                    <div class="rounded-md bg-primary p-1.5 text-primary-foreground">
                        <LayoutDashboard class="size-4" />
                    </div>
                    <div>
                        <span class="text-sm font-semibold">PEN-Plus</span>
                        <p class="text-[10px] text-muted-foreground">Reporting</p>
                    </div>
                </div>
                <button class="lg:hidden" @click="closeMobile">
                    <X class="size-4 text-muted-foreground" />
                </button>
            </div>

            <nav class="flex-1 overflow-y-auto py-3 px-2">
                <div v-for="section in sections" :key="section.label" class="mb-4">
                    <p class="mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {{ section.label }}
                    </p>
                    <Link
                        v-for="item in section.items"
                        :key="item.href"
                        :href="item.href"
                        :title="item.label"
                        @click="closeMobile"
                        :class="[
                            'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
                            isActive(item.href)
                                ? 'bg-primary/10 font-medium text-primary'
                                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                        ]"
                    >
                        <component :is="item.icon" class="size-4 shrink-0" />
                        <span class="flex-1 truncate">{{ item.label }}</span>
                        <span
                            v-if="item.pro"
                            class="shrink-0 rounded-full bg-orange-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-orange-700"
                        >
                            Pro
                        </span>
                    </Link>
                </div>
            </nav>

            <div class="border-t p-3">
                <div class="mb-2 flex items-center gap-2 px-1">
                    <div class="min-w-0 flex-1">
                        <p class="truncate text-xs font-medium">{{ auth?.user?.firstname }} {{ auth?.user?.lastname }}</p>
                        <p class="truncate text-[10px] text-muted-foreground">{{ auth?.user?.email }}</p>
                    </div>
                </div>
                <div class="flex gap-2">
                    <Button as="a" href="/admin" variant="outline" size="sm" class="flex-1 justify-center">
                        Admin ↗
                    </Button>
                    <form id="logout-form" method="POST" action="/logout" class="flex-1">
                        <input type="hidden" name="_token" :value="page.props.csrf_token" />
                        <Button type="button" variant="ghost" size="sm" class="w-full justify-center" @click="logout">
                            <LogOut class="size-4" />
                        </Button>
                    </form>
                </div>
            </div>
        </aside>

        <div
            v-if="mobileOpen"
            class="fixed inset-0 z-40 bg-black/50 lg:hidden print:hidden"
            @click="closeMobile"
        />

        <div class="flex flex-1 flex-col">
            <header class="flex h-14 items-center gap-4 border-b bg-card px-4 lg:hidden print:hidden">
                <button @click="mobileOpen = true" class="text-muted-foreground">
                    <ChevronRight class="size-5" />
                </button>
                <span class="text-sm font-medium">PEN-Plus Reporting</span>
            </header>

            <main class="flex-1">
                <slot />
            </main>
        </div>
    </div>
</template>