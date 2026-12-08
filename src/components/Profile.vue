<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { Test } from '../lib/types'

// Профиль Т-баллов: по панели на группу шкал, ось общая.
const props = defineProps<{ test: Test; series: { label: string; color: string; t: Record<string, number> }[] }>()

const box = ref<HTMLElement>()
const width = ref(320)
let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(() => { width.value = Math.max(240, box.value?.firstElementChild?.clientWidth ?? 320) })
  ro.observe(box.value!)
})
onUnmounted(() => ro?.disconnect())

// Без норм Т-балла нет, такие шкалы есть только в таблице.
const scales = computed(() => props.test.scales.filter(s => s.norm))
const kinds = computed(() => [...new Set(scales.value.map(s => s.kind))].map(kind => ({ kind, scales: scales.value.filter(s => s.kind === kind) })))
const axis = computed(() => {
  const t = props.series.flatMap(s => scales.value.map(x => s.t[x.code]!))
  const lo = Math.floor(Math.min(40, ...t) / 10) * 10, hi = Math.ceil(Math.max(60, ...t) / 10) * 10
  return { ticks: Array.from({ length: (hi - lo) / 10 + 1 }, (_, i) => lo + i * 10), x: (v: number) => 12 + ((v - lo) / (hi - lo)) * (width.value - 24) }
})
const rowH = computed(() => 34 + props.series.length * 14)
const num = (v: number) => v.toLocaleString('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
</script>

<template>
  <div ref="box" class="profile">
    <p v-if="!scales.length" class="hint">Нормы не заданы, поэтому Т-баллов нет. Сырые баллы есть в таблице.</p>
    <figure v-for="k in kinds" :key="k.kind">
      <figcaption v-if="k.kind">{{ k.kind }}</figcaption>
      <svg :viewBox="`0 0 ${width} ${k.scales.length * rowH + 24}`" :width="width" :height="k.scales.length * rowH + 24" role="img" :aria-label="`${k.kind || test.title}: Т-баллы по шкалам, значения есть в таблице`">
        <g v-for="t in axis.ticks" :key="t">
          <line :x1="axis.x(t)" :x2="axis.x(t)" y1="0" :y2="k.scales.length * rowH" :class="t === 50 ? 'base' : 'grid'" />
          <text :x="axis.x(t)" :y="k.scales.length * rowH + 18" text-anchor="middle">{{ t }}</text>
        </g>
        <g v-for="(s, i) in k.scales" :key="s.code" :transform="`translate(0 ${i * rowH})`">
          <text x="0" y="16" class="name">{{ s.short }} {{ s.title }}</text>
          <g v-for="(d, j) in series" :key="d.label">
            <line :x1="axis.x(50)" :x2="axis.x(d.t[s.code]!)" :y1="30 + j * 14" :y2="30 + j * 14" :stroke="d.color" stroke-width="2" />
            <circle :cx="axis.x(d.t[s.code]!)" :cy="30 + j * 14" r="5" :fill="d.color" class="dot" />
            <rect x="0" :y="23 + j * 14" :width="width" height="14" fill="transparent"><title>{{ s.title }}, {{ d.label }}: {{ num(d.t[s.code]!) }}</title></rect>
          </g>
        </g>
      </svg>
    </figure>
  </div>
</template>
