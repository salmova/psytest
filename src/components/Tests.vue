<script lang="ts">
import { ref } from 'vue'
import type { TestForm } from '../lib/testForm'

// Вне компонента: черновик теста не пропадает при переходе на другую вкладку или к экрану испытуемого.
const form = ref<TestForm>()
/** Код изменяемого теста, пусто для нового */
const source = ref('')
/** Форма в момент открытия: если она не изменилась, окно закрывается без вопроса. */
const initial = ref('')
/** Только что сохранённый тест: к нему прокручиваем список, когда он появится. */
const fresh = ref('')
</script>

<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { scaleName } from '../lib/export'
import { confirm } from '../lib/confirm'
import { calm, grow, shrink } from '../lib/motion'
import { hasOpen, kindOf } from '../lib/scoring'
import { repo } from '../lib/store'
import { blankForm, freeCode, toForm } from '../lib/testForm'
import type { Config, ResponseRow, Scale, Test } from '../lib/types'
import Sheet from './Sheet.vue'
import TestEditor from './TestEditor.vue'

const props = defineProps<{ config: Config; rows: ResponseRow[] }>()
const emit = defineEmits<{ changed: [message: string] }>()

// Код удалённого теста остаётся занят, пока тест с ним есть в опросе.
const codes = computed(() => [...new Set([...props.config.tests, ...props.config.surveys.flatMap(s => s.battery?.tests ?? [])].map(t => t.code))])
const surveysWith = (t: Test) => props.config.surveys.filter(s => s.tests.includes(t.code))
const used = (t: Test) => surveysWith(t).length > 0
const titles = (list: string[]) => list.map(s => `«${s}»`).join(', ')
const answered = computed(() => new Set(props.rows.map(r => r.survey)))
/** Опросы с ответами, куда входит тест: пока они есть, тест не меняется. */
const blocking = (t: Test) => surveysWith(t).filter(s => answered.value.has(s.id))
/** Опросы, куда сразу попадёт правка изменяемого теста. */
const reach = computed(() => {
  const t = props.config.tests.find(x => x.code === source.value)
  return t ? surveysWith(t).map(s => s.title) : []
})
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one)
const loaded = computed(() => (props.config.tests.length ? `Тестов загружено: ${props.config.tests.length}.` : 'Тестов пока нет.'))

function edit(f: TestForm, code = '') {
  form.value = f
  source.value = code
  initial.value = JSON.stringify(f)
}
async function close() {
  const dirty = JSON.stringify(form.value) !== initial.value
  if (!dirty || await confirm({ title: 'Закрыть без сохранения?', text: 'Введённое в форму не сохранится.', ok: 'Закрыть без сохранения', cancel: 'Продолжить' })) form.value = undefined
}
async function copy(t: Test) {
  const code = freeCode(codes.value), title = t.title + ', копия'
  if (!hasOpen(t)) return edit({ ...toForm(t), code, title })
  // Тест со свободными ответами редактор пока не открывает: копию сохраняем сразу.
  await repo.saveTest({ ...(JSON.parse(JSON.stringify(t)) as Test), code, title })
  fresh.value = code
  emit('changed', `Создана копия «${title}» с кодом ${code}.`)
}

async function save(t: Test) {
  const updated = await repo.saveTest(t)
  // Код могли изменить: старую запись убираем, только когда новая уже сохранена.
  if (source.value && source.value !== t.code) await repo.removeTest(source.value)
  form.value = undefined
  fresh.value = t.code
  emit('changed', `Тест «${t.title}» сохранён. ` + (updated.length
    ? `Новая версия уже в ${plural(updated.length, 'опросе', 'опросах')} ${titles(updated)}.`
    : 'Проверьте его в предпросмотре, затем добавьте в опрос в разделе «Опросы и ссылки».'))
}
// Кабинет перечитывает список после сохранения: тогда новый тест раскрывается, и мы плавно прокручиваем к нему.
watch(() => props.config, async () => {
  if (!fresh.value) return
  const code = fresh.value
  fresh.value = ''
  await nextTick()
  document.getElementById('test-' + code)?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' })
})
async function remove(t: Test) {
  const list = surveysWith(t).map(s => `«${s.title}»`).join(', ')
  const ok = await confirm({
    title: `Удалить тест «${t.title}»?`,
    text: used(t)
      ? `Тест входит в ${surveysWith(t).length > 1 ? 'опросы' : 'опрос'} ${list}. Там он останется вместе с собранными ответами: у опроса своя копия теста. Из списка тестов он пропадёт, и добавить его в новый опрос будет нельзя.`
      : 'Тест ещё не входит ни в один опрос. Восстановить его не получится.',
    ok: 'Удалить тест',
  })
  if (!ok) return
  await repo.removeTest(t.code)
  emit('changed', `Тест «${t.title}» удалён.`)
}

const num = (v?: number) => v?.toLocaleString('ru') ?? '–'
const keyText = (s: Scale) => s.count
  ? `Число записей в вопросе ${s.count.n}${s.count.rate === undefined ? '' : ` с оценкой «${s.count.rate}»`}`
  : s.items.map(i => i.n + (i.reverse ? ' (обр.)' : '') + (i.weight ? ` ×${i.weight}` : '')).join(', ')
/** Что отвечает испытуемый: общие варианты или виды вопросов. */
function answersText(t: Test) {
  if (!hasOpen(t)) return 'Ответы: ' + t.options.map(o => `${o.value} = ${o.label}`).join('; ')
  const kinds = t.items.map(i => kindOf(i) === 'list'
    ? `список ответов${i.list!.rate ? ' с оценкой ' + i.list!.rate.options.map(o => `«${o.value}»`).join(', ') : ''}`
    : kindOf(i) === 'text' ? 'ответ своими словами' : 'выбор варианта')
  return 'Вопросы: ' + [...new Set(kinds)].join('; ')
}
const scalesOf = (t: Test, n: number) => t.scales.filter(s => s.items.some(i => i.n === n)).map(s => s.short).join(', ')
</script>

<template>
  <section class="keys">
    <div class="head">
      <p>{{ loaded }} Вопросы, ключ и нормы каждого теста. Чтобы дать тест испытуемым, добавьте его в опрос в разделе «Опросы и ссылки».</p>
      <button type="button" @click="edit(blankForm(codes))">Добавить тест</button>
    </div>
    <TransitionGroup :css="false" @enter="grow" @leave="shrink">
    <article v-for="(t, k) in config.tests" :id="'test-' + t.code" :key="t.code">
      <h2><span class="idx">{{ k + 1 }}.</span> {{ t.title }}</h2>
      <p>Вопросов: {{ t.items.length }}, шкал: {{ t.scales.length }}. {{ answersText(t) }}.</p>
      <div class="actions">
        <a class="button" :href="'#preview/' + t.code" :aria-label="'Предпросмотр: ' + t.title">Предпросмотр</a>
        <button type="button" class="ghost" :aria-disabled="blocking(t).length || hasOpen(t) ? 'true' : undefined" :aria-label="'Изменить: ' + t.title" :aria-describedby="used(t) || hasOpen(t) ? 'use-' + t.code : undefined" @click="blocking(t).length || hasOpen(t) || edit(toForm(t), t.code)">Изменить</button>
        <button type="button" class="ghost" :aria-label="'Создать копию: ' + t.title" @click="copy(t)">Создать копию</button>
        <button type="button" class="ghost" :aria-label="'Удалить: ' + t.title" @click="remove(t)">Удалить</button>
      </div>
      <p v-if="blocking(t).length" :id="'use-' + t.code" class="hint why"><span>По {{ plural(blocking(t).length, 'опросу', 'опросам') }} {{ titles(blocking(t).map(s => s.title)) }} уже есть ответы, поэтому тест не меняется. Для новой версии создайте копию.</span></p>
      <p v-else-if="hasOpen(t)" :id="'use-' + t.code" class="hint why"><span>В тесте есть ответы своими словами: в кабинете такой тест пока не редактируется, только в файле библиотеки.</span></p>
      <p v-else-if="used(t)" :id="'use-' + t.code" class="hint">Входит в {{ plural(surveysWith(t).length, 'опрос', 'опросы') }} {{ titles(surveysWith(t).map(s => s.title)) }}, ответов там пока нет.</p>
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
        <p v-if="t.scales.some(x => x.norm)" class="hint">Т = 50 + 10 · (X − M) / SD.</p>
      </details>
      <details><summary>Тексты всех вопросов</summary><ol><li v-for="i in t.items" :key="i.n">{{ i.text }} <b>{{ scalesOf(t, i.n) }}</b></li></ol></details>
    </article>
    </TransitionGroup>

    <!-- Черновик хранится вне компонента, поэтому окно откроется снова, если вернуться на вкладку, не закрыв его. -->
    <Sheet :open="!!form" :title="source ? 'Изменить тест' : 'Новый тест'" wide @dismiss="close">
      <p v-if="reach.length" class="note" role="note">Изменения сразу попадут в {{ plural(reach.length, 'опрос', 'опросы') }} {{ titles(reach) }}.</p>
      <TestEditor v-if="form" v-model="form" :taken="codes.filter(c => c !== source)" :lock-code="reach.length > 0" @save="save" @cancel="close" />
    </Sheet>
  </section>
</template>
