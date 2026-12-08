<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { Test } from '../lib/types'

// Классический профиль: шкалы по горизонтали, Т-баллы по вертикали, по панели на группу шкал, ось у всех общая.
const props = defineProps<{ test: Test; series: { label: string; color: string; t: Record<string, number> }[] }>()

const LEFT = 30, TOP = 20, PLOT = 240
const box = ref<HTMLElement>()
const width = ref(320)
const hover = ref('')
let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(() => { width.value = Math.max(240, box.value?.firstElementChild?.clientWidth ?? 320) })
  ro.observe(box.value!)
})
onUnmounted(() => ro?.disconnect())

// Без норм Т-балла нет, такие шкалы есть только в таблице.
const scales = computed(() => props.test.scales.filter(s => s.norm))
const kinds = computed(() => [...new Set(scales.value.map(s => s.kind))].map(kind => {
  const list = scales.value.filter(s => s.kind === kind)
  const step = (width.value - LEFT) / list.length
  return { kind, step, scales: list.map((s, i) => ({ ...s, x: LEFT + step * (i + 0.5) })) }
}))
// 20–80 всегда на экране, чтобы малые различия не казались большими и профили можно было сравнивать на глаз.
const axis = computed(() => {
  const t = props.series.flatMap(s => scales.value.map(x => s.t[x.code]!))
  const lo = Math.floor(Math.min(20, ...t) / 10) * 10, hi = Math.ceil(Math.max(80, ...t) / 10) * 10
  return { ticks: Array.from({ length: (hi - lo) / 10 + 1 }, (_, i) => lo + i * 10), y: (v: number) => TOP + ((hi - v) / (hi - lo)) * PLOT }
})
const num = (v: number) => v.toLocaleString('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
</script>

<template>
  <p v-if="!scales.length" class="hint">Нормы не заданы, поэтому Т-баллов нет. Сырые баллы есть в таблице.</p>
  <template v-else>
    <div ref="box" class="profile">
      <figure v-for="k in kinds" :key="k.kind" @pointerleave="hover = ''">
        <figcaption v-if="k.kind">{{ k.kind }}</figcaption>
        <div class="plot">
          <svg :viewBox="`0 0 ${width} ${TOP + PLOT + 30}`" :width="width" :height="TOP + PLOT + 30" role="img" :aria-label="`${k.kind || test.title}: профиль Т-баллов, значения есть в таблице`">
            <rect :x="LEFT" :y="axis.y(60)" :width="width - LEFT" :height="axis.y(40) - axis.y(60)" class="norm" />
            <g v-for="t in axis.ticks" :key="t">
              <line :x1="LEFT" :x2="width" :y1="axis.y(t)" :y2="axis.y(t)" :class="t === 50 ? 'base' : 'grid'" />
              <text :x="LEFT - 8" :y="axis.y(t) + 5" text-anchor="end">{{ t }}</text>
            </g>
            <line v-for="s in k.scales.filter(s => s.code === hover)" :key="s.code" :x1="s.x" :x2="s.x" :y1="TOP" :y2="TOP + PLOT" class="base" />
            <g v-for="d in series" :key="d.label">
              <polyline :points="k.scales.map(s => `${s.x},${axis.y(d.t[s.code]!)}`).join(' ')" :stroke="d.color" class="line" />
              <circle v-for="s in k.scales" :key="s.code" :cx="s.x" :cy="axis.y(d.t[s.code]!)" r="5" :fill="d.color" class="dot" />
              <template v-if="series.length === 1"><text v-for="s in k.scales" :key="s.code" :x="s.x" :y="axis.y(d.t[s.code]!) - 11" text-anchor="middle" class="name">{{ Math.round(d.t[s.code]!) }}</text></template>
            </g>
            <g v-for="s in k.scales" :key="s.code">
              <text :x="s.x" :y="TOP + PLOT + 22" text-anchor="middle" class="name">{{ s.short }}</text>
              <rect :x="s.x - k.step / 2" y="0" :width="k.step" :height="TOP + PLOT + 30" fill="transparent" @pointerenter="hover = s.code" @pointerdown="hover = s.code" />
            </g>
          </svg>
          <div v-for="s in k.scales.filter(s => s.code === hover)" :key="s.code" class="tooltip" :style="s.x < width / 2 ? { left: s.x + 12 + 'px' } : { right: width - s.x + 12 + 'px' }">
            <b>{{ s.short }} {{ s.title }}</b>
            <span v-for="d in series" :key="d.label"><i :style="{ background: d.color }" />{{ d.label }}: {{ num(d.t[s.code]!) }}</span>
          </div>
        </div>
        <ul><li v-for="s in k.scales" :key="s.code"><b>{{ s.short }}</b> {{ s.title }}</li></ul>
      </figure>
    </div>
    <p class="hint">Серая полоса от 40 до 60 – средний диапазон. 50 – среднее по норме, 10 баллов – одно стандартное отклонение.</p>
  </template>
</template>
