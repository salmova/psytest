<script setup lang="ts">
import { computed, ref } from 'vue'
import { scaleName } from '../lib/export'
import { ageMode } from '../lib/fields'
import { scaleRange } from '../lib/scoring'
import { cronbach, mean, median, variance } from '../lib/stats'
import type { Battery, ResponseRow, Test } from '../lib/types'
import Profile from './Profile.vue'

const props = defineProps<{ battery: Battery; rows: ResponseRow[]; waveChosen: boolean }>()
// Для другого опроса Admin создаёт компонент заново, поэтому battery здесь не меняется.
const { battery } = props

type Grouping = { title: string; groups: { label: string; has: (r: ResponseRow) => boolean }[] }
/** Группы по вариантам вопроса анкеты, если такой вопрос в опросе есть и вариантов не больше трёх. */
const byField = (code: string, title: string): Record<string, Grouping> => {
  const f = battery.fields.find(x => x.code === code && x.options && x.options.length <= 3 && (x.kind ?? 'choice') === 'choice')
  return f ? { [code]: { title, groups: f.options!.map(o => ({ label: o.label, has: r => r.fields[code] === o.value })) } } : {}
}
// Не больше трёх групп: столько цветов остаются различимыми при дальтонизме.
const groupings: Record<string, Grouping> = {
  ...byField('SEX', 'Пол'),
  ...(ageMode(battery.fields) !== 'none' && { age: { title: 'Возраст', groups: [['18–29', 18, 29], ['30–44', 30, 44], ['45 и старше', 45, 200]].map(([label, a, b]) => ({ label: label as string, has: (r: ResponseRow) => r.age !== null && r.age >= +a! && r.age <= +b! })) } }),
  ...byField('EDU', 'Образование'),
  wave: { title: 'Замеры 1 и 2', groups: [1, 2].map(w => ({ label: `Замер ${w}`, has: r => r.wave === w })) },
}
/** Профиль Т-баллов строится, только если у шкал есть нормы. */
const normed = battery.tests.some(t => t.scales.some(s => s.norm))
const scales = battery.tests.flatMap(test => test.scales.map(scale => ({ test, scale, key: `${test.code}.${scale.code}` })))
const group = ref(Object.keys(groupings)[0]!)
// Опрос без шкал (или без опросов вовсе) – графиков нет, но экран не падает.
const key = ref(scales[0]?.key ?? '')
const chosen = computed(() => scales.find(s => s.key === key.value) ?? scales[0]!)

const firstOnly = computed(() => !props.waveChosen && group.value !== 'wave')
/** Повторные замеры одного человека зависимы: в сравнение групп берём первый, в сравнение замеров только прошедших оба. */
const used = computed(() => {
  if (group.value !== 'wave') return firstOnly.value ? props.rows.filter(r => r.wave === 1) : props.rows
  const ids = (w: number) => new Set(props.rows.filter(r => r.wave === w).map(r => r.participant))
  const a = ids(1), b = ids(2)
  return props.rows.filter(r => r.wave <= 2 && a.has(r.participant) && b.has(r.participant))
})
const single = computed(() => (props.waveChosen ? props.rows : props.rows.filter(r => r.wave === 1)))

const groups = computed(() => groupings[group.value]!.groups.map((g, i) => ({ ...g, color: `var(--s${i + 1})`, rows: used.value.filter(g.has) })).filter(g => g.rows.length))
const series = (test: Test) => groups.value.map(g => ({
  label: g.label, color: g.color,
  t: Object.fromEntries(test.scales.map(s => [s.code, mean(g.rows.map(r => r.scores[test.code]!.t[s.code] ?? NaN))])),
}))
const num = (v: number | null, d = 1) => (v === null || !Number.isFinite(v) ? '–' : v.toLocaleString('ru', { minimumFractionDigits: d, maximumFractionDigits: d }))

const hist = computed(() => {
  const { test, scale } = chosen.value
  const { lo, hi } = scaleRange(test, scale)
  const step = Math.max(1, Math.ceil((hi - lo + 1) / 24))
  const bins = Array.from({ length: Math.ceil((hi - lo + 1) / step) }, (_, i) => ({ from: lo + i * step, to: Math.min(hi, lo + (i + 1) * step - 1), n: 0 }))
  for (const r of single.value) bins[Math.min(bins.length - 1, Math.floor((r.scores[test.code]!.raw[scale.code]! - lo) / step))]!.n++
  const max = Math.max(1, ...bins.map(b => b.n))
  return bins.map(b => ({ ...b, h: (b.n / max) * 100, label: b.from === b.to ? `${b.from}` : `${b.from}–${b.to}` }))
})
const table = computed(() => scales.map(({ test, scale, key }) => {
  const x = single.value.map(r => r.scores[test.code]!.raw[scale.code]!)
  return { key, title: `${scale.short} ${scaleName(scale)}`, n: x.length, m: mean(x), sd: x.length > 1 ? Math.sqrt(variance(x)) : null, med: median(x), min: Math.min(...x), max: Math.max(...x), a: cronbach(test, scale, single.value) }
}))
</script>

<template>
  <div class="charts">
    <p v-if="!scales.length" class="empty">В этом опросе нет шкал, графики строить не по чему.</p>
    <p v-else-if="!rows.length" class="empty">По этим фильтрам нет данных для графиков.</p>
    <template v-else>
      <section v-if="normed">
        <header>
          <h2>Средний профиль по группам, <span class="nowrap">Т-баллы</span></h2>
          <label>Сравнить<select id="g-by" v-model="group"><option v-for="(g, k) in groupings" :key="k" :value="k">{{ g.title }}</option></select></label>
        </header>
        <p v-if="!groups.length" class="empty">{{ group === 'wave' ? 'Среди выбранных нет людей, прошедших оба замера.' : 'Нет данных для сравнения.' }}</p>
        <template v-else>
          <ul class="legend"><li v-for="g in groups" :key="g.label"><i :style="{ background: g.color }" />{{ g.label }}, n = {{ g.rows.length }}</li></ul>
          <template v-for="t in battery.tests.filter(x => x.scales.some(y => y.norm))" :key="t.code"><h3 v-if="battery.tests.length > 1">{{ t.title }}</h3><Profile :test="t" :series="series(t)" /></template>
          <p class="hint">{{ group === 'wave' ? 'Учтены только прошедшие оба замера.' : firstOnly ? 'Учтён только первый замер каждого респондента.' : '' }}</p>
          <details><summary>Значения таблицей</summary>
            <div class="table"><table>
              <thead><tr><th scope="col">Шкала</th><th v-for="g in groups" :key="g.label" scope="col" class="num">{{ g.label }}</th></tr></thead>
              <tbody><tr v-for="s in scales.filter(x => x.scale.norm)" :key="s.key"><th scope="row">{{ s.scale.short }} {{ scaleName(s.scale) }}</th><td v-for="d in series(s.test)" :key="d.label" class="num">{{ num(d.t[s.scale.code]!) }}</td></tr></tbody>
            </table></div>
          </details>
        </template>
      </section>

      <section v-if="single.length">
        <header>
          <h2>Распределение сырых баллов</h2>
          <label>Шкала<select id="g-scale" v-model="key"><option v-for="s in scales" :key="s.key" :value="s.key">{{ s.scale.short }} {{ scaleName(s.scale) }}</option></select></label>
        </header>
        <ol class="hist" :aria-label="'Число респондентов по баллам, шкала ' + chosen.scale.title">
          <li v-for="b in hist" :key="b.label" :title="`${b.label}: ${b.n} чел.`"><span>{{ b.n || '' }}</span><i :style="{ height: b.h * 1.5 + 'px' }" /><small>{{ b.label }}</small></li>
        </ol>
        <p class="hint">По горизонтали баллы, над столбцами число респондентов.</p>
      </section>

      <section v-if="single.length">
        <h2>Описательная статистика, сырые баллы</h2>
        <div class="table" tabindex="0" role="region" aria-label="Описательная статистика">
          <table>
            <thead><tr><th scope="col">Шкала</th><th scope="col" class="num">n</th><th scope="col" class="num">M</th><th scope="col" class="num">SD</th><th scope="col" class="num">Me</th><th scope="col" class="num">Мин.</th><th scope="col" class="num">Макс.</th><th scope="col" class="num">α</th></tr></thead>
            <tbody><tr v-for="r in table" :key="r.key"><th scope="row">{{ r.title }}</th><td class="num">{{ r.n }}</td><td class="num">{{ num(r.m, 2) }}</td><td class="num">{{ num(r.sd, 2) }}</td><td class="num">{{ num(r.med) }}</td><td class="num">{{ r.min }}</td><td class="num">{{ r.max }}</td><td class="num">{{ num(r.a, 2) }}</td></tr></tbody>
          </table>
        </div>
        <p class="hint">α – альфа Кронбаха, внутренняя согласованность шкалы.{{ waveChosen ? '' : ' Учтён первый замер.' }}</p>
      </section>
    </template>
  </div>
</template>
