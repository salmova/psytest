<script lang="ts">
import { ref } from 'vue'
import type { TestForm } from '../lib/testForm'

// Вне компонента: черновик теста не пропадает при переходе на другую вкладку или к экрану испытуемого.
const form = ref<TestForm>()
/** Код изменяемого теста, пусто для нового */
const source = ref('')
</script>

<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { scaleName } from '../lib/export'
import { repo } from '../lib/store'
import { blankForm, freeCode, toForm } from '../lib/testForm'
import type { Config, Scale, Test } from '../lib/types'
import TestEditor from './TestEditor.vue'

const props = defineProps<{ config: Config }>()
const emit = defineEmits<{ changed: [message: string] }>()

const codes = computed(() => props.config.tests.map(t => t.code))
const used = (t: Test) => props.config.surveys.some(s => s.tests.includes(t.code))
const ask = ref('')

async function edit(f: TestForm, code = '') {
  form.value = f
  source.value = code
  await nextTick()
  scrollTo(0, 0)
  document.getElementById('ed-name')?.focus({ preventScroll: true })
}
const copy = (t: Test) => edit({ ...toForm(t), code: freeCode(codes.value), title: t.title + ', копия' })

async function save(t: Test) {
  // Код могли изменить: тогда старую запись убираем.
  if (source.value && source.value !== t.code) await repo.removeTest(source.value)
  await repo.saveTest(t)
  form.value = undefined
  scrollTo(0, 0)
  emit('changed', `Тест «${t.title}» сохранён. Проверьте его в предпросмотре, затем создайте ссылку в разделе «Опросы и ссылки».`)
}
async function remove(t: Test) {
  await repo.removeTest(t.code)
  ask.value = ''
  emit('changed', `Тест «${t.title}» удалён.`)
}

const num = (v?: number) => v?.toLocaleString('ru') ?? '–'
const keyText = (s: Scale) => s.items.map(i => i.n + (i.reverse ? ' (обр.)' : '') + (i.weight ? ` ×${i.weight}` : '')).join(', ')
const scalesOf = (t: Test, n: number) => t.scales.filter(s => s.items.some(i => i.n === n)).map(s => s.short).join(', ')
</script>

<template>
  <TestEditor v-if="form" v-model="form" :taken="codes.filter(c => c !== source)" :is-new="!source" @save="save" @cancel="form = undefined" />
  <section v-else class="keys">
    <button type="button" @click="edit(blankForm(codes))">Добавить тест</button>
    <article v-for="t in config.tests" :key="t.code">
      <h2>{{ t.title }}</h2>
      <p>Вопросов: {{ t.items.length }}, шкал: {{ t.scales.length }}. Ответы: {{ t.options.map(o => `${o.value} = ${o.label}`).join('; ') }}.</p>
      <div class="actions">
        <a class="button" :href="'#preview/' + t.code" :aria-label="'Предпросмотр: ' + t.title">Предпросмотр</a>
        <button v-if="!used(t)" type="button" class="ghost" :aria-label="'Изменить: ' + t.title" @click="edit(toForm(t), t.code)">Изменить</button>
        <button type="button" class="ghost" :aria-label="'Создать копию: ' + t.title" @click="copy(t)">Создать копию</button>
        <template v-if="!used(t)">
          <button v-if="ask !== t.code" type="button" class="ghost" :aria-label="'Удалить: ' + t.title" @click="ask = t.code">Удалить</button>
          <template v-else><span>Удалить тест?</span><button type="button" class="red" @click="remove(t)">Удалить</button><button type="button" class="ghost" @click="ask = ''">Отмена</button></template>
        </template>
      </div>
      <p v-if="used(t)" class="hint">Тест уже входит в опрос, поэтому его вопросы и ключ не меняются. Для новой версии сделайте копию.</p>
      <details>
        <summary>Ключ и нормы</summary>
        <div class="table" tabindex="0" role="region" :aria-label="'Ключ: ' + t.title">
          <table>
            <thead><tr><th scope="col">Шкала или индекс</th><th scope="col">Вопросы или формула</th><th scope="col" class="num">M</th><th scope="col" class="num">SD</th></tr></thead>
            <tbody>
              <tr v-for="s in t.scales" :key="s.code"><th scope="row">{{ s.short }} {{ scaleName(s) }}</th><td>{{ keyText(s) }}</td><td class="num">{{ num(s.norm?.m) }}</td><td class="num">{{ num(s.norm?.sd) }}</td></tr>
              <tr v-for="i in t.indices" :key="i.code"><th scope="row">{{ i.title }}</th><td>{{ i.formula }}</td><td class="num">–</td><td class="num">–</td></tr>
            </tbody>
          </table>
        </div>
        <p class="hint">Т = 50 + 10 · (X − M) / SD.</p>
      </details>
      <details><summary>Тексты всех вопросов</summary><ol><li v-for="i in t.items" :key="i.n">{{ i.text }} <b>{{ scalesOf(t, i.n) }}</b></li></ol></details>
    </article>
  </section>
</template>
