<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { linkTo } from '../lib/clipboard'
import { confirm } from '../lib/confirm'
import { forResearcher, forRespondent } from '../lib/fields'
import { formOf, forms } from '../lib/forms'
import { grow, shrink } from '../lib/motion'
import { repo } from '../lib/store'
import type { Config, ResponseRow, Survey, Test } from '../lib/types'
import CopyText from './CopyText.vue'
import Sheet from './Sheet.vue'

const props = defineProps<{ config: Config; rows: ResponseRow[] }>()
const emit = defineEmits<{ changed: [message: string]; results: [id: string] }>()

const form = reactive({ title: '', tests: [] as string[], form: 'NONE' })
const tried = ref(false)
const adding = ref(false)
type Item = Survey & { n: number }
/** Опрос, который правим; пусто, когда создаём новый. */
const editing = ref<Item>()
/** Форма в момент открытия: если она не изменилась, окно закрывается без вопроса. */
let initial = ''
const root = ref<HTMLElement>()
// Название из копии теста в опросе: с ней отвечают испытуемые, даже если тест в списке уже изменён или удалён.
const name = (s: Survey, code: string) => (s.battery?.tests.find(t => t.code === code) ?? props.config.tests.find(t => t.code === code))?.title ?? code
const list = computed(() => props.config.surveys.map(s => ({ ...s, n: props.rows.filter(r => r.survey === s.id).length })))
/** Подпись анкеты на карточке опроса; у опросов до шаблонов анкета краткая. */
const formTitle = (s: Survey) => {
  const f = formOf(s.battery?.form ?? s.form)
  return f.fields.length ? `Анкета: ${f.title}` : 'Без анкеты'
}
/** Сколько вопросов анкеты у испытуемого и у исследователя. */
const formSize = (code: string) => {
  const f = formOf(code).fields, a = forRespondent(f).length, b = forResearcher(f).length
  return !a ? '' : `вопросов: ${a}${b ? `, ещё ${b} заполняет исследователь` : ''}`
}
/** В опросе есть ответы: анкета и тесты в нём не меняются. */
const locked = computed(() => !!editing.value?.n)
// Тесты для выбора: весь список и тесты опроса, которых в списке уже нет.
const choices = computed<Test[]>(() => [
  ...props.config.tests,
  ...(editing.value?.battery?.tests.filter(t => !props.config.tests.some(x => x.code === t.code)) ?? []),
])

async function run(action: Promise<unknown>, message: string) {
  await action
  emit('changed', message)
}
async function removeSurvey(s: { id: string; title: string }) {
  if (await confirm({ title: `Удалить опрос «${s.title}»?`, text: `Ссылка с окончанием ${s.id} перестанет открываться. Ответов в опросе нет.` })) await run(repo.removeSurvey(s.id), `Опрос «${s.title}» удалён.`)
}
function start(s?: Item) {
  editing.value = s
  Object.assign(form, { title: s?.title ?? '', tests: [...(s?.tests ?? [])], form: s ? formOf(s.battery?.form ?? s.form).code : 'NONE' })
  initial = JSON.stringify(form)
  tried.value = false
  adding.value = true
}
async function close() {
  const dirty = JSON.stringify(form) !== initial
  if (!dirty || await confirm({ title: 'Закрыть без сохранения?', text: 'Введённое в форму не сохранится.', ok: 'Закрыть без сохранения', cancel: 'Продолжить' })) adding.value = false
}
async function submit() {
  tried.value = true
  if (!form.title.trim() || !form.tests.length) return root.value?.querySelector<HTMLElement>(form.title.trim() ? '[type=checkbox]' : '#sv-title')?.focus()
  const title = form.title.trim()
  if (editing.value) {
    await repo.updateSurvey(editing.value.id, title, form.tests, form.form)
    adding.value = false
    return emit('changed', `Опрос «${title}» сохранён.`)
  }
  const s = await repo.addSurvey(title, form.tests, form.form)
  adding.value = false
  emit('changed', `Опрос «${s.title}» создан, его ссылка заканчивается на ${s.id}.`)
}
</script>

<template>
  <section class="surveys">
    <div class="head">
      <p>У каждого опроса своя ссылка, в нём один тест или несколько подряд. Испытуемый ничего не выбирает и видит только тесты по своей ссылке.</p>
      <button type="button" @click="start()">Добавить опрос</button>
    </div>

    <TransitionGroup :css="false" @enter="grow" @leave="shrink">
    <article v-for="(s, k) in list" :key="s.id">
      <h2><span class="idx">{{ k + 1 }}.</span> {{ s.title }}</h2>
      <p class="url"><CopyText :text="linkTo('#t/' + s.id)" :label="'Ссылка на опрос ' + s.title" /></p>
      <p class="form-name">{{ formTitle(s) }}</p>
      <ol><li v-for="c in s.tests" :key="c">{{ name(s, c) }}</li></ol>
      <p class="state"><span>{{ s.open ? 'Набор идёт' : 'Набор остановлен' }}</span><span>Прохождений: {{ s.n }}</span></p>
      <div class="actions">
        <a class="button" :href="'#try/' + s.id" :aria-label="'Предпросмотр опроса ' + s.title + ': ответы не сохраняются'">Предпросмотр</a>
        <button type="button" class="ghost" :aria-label="'Ответы: ' + s.title" @click="emit('results', s.id)">Ответы</button>
        <button type="button" class="ghost" :aria-label="'Изменить опрос ' + s.title" @click="start(s)">Изменить</button>
        <button type="button" class="ghost" :aria-label="(s.open ? 'Остановить набор: ' : 'Возобновить набор: ') + s.title" @click="run(repo.setOpen(s.id, !s.open), s.open ? `Набор в «${s.title}» остановлен. Кто уже начал, сможет закончить.` : `Набор в «${s.title}» возобновлён.`)">{{ s.open ? 'Остановить набор' : 'Возобновить набор' }}</button>
        <button v-if="!s.n" type="button" class="ghost" :aria-label="'Удалить опрос ' + s.title" @click="removeSurvey(s)">Удалить</button>
      </div>
    </article>
    </TransitionGroup>

    <Sheet :open="adding" :title="editing ? 'Изменить опрос' : 'Новый опрос'" @dismiss="close">
      <form ref="root" novalidate @submit.prevent="submit">
        <div class="field" :data-bad="tried && !form.title.trim() ? '' : undefined">
          <label for="sv-title">Название, его видит только исследователь</label>
          <input id="sv-title" v-model="form.title" autocomplete="off" autofocus required :aria-invalid="tried && !form.title.trim()" aria-describedby="e-sv-title">
          <p id="e-sv-title" class="err" role="alert">{{ tried && !form.title.trim() ? 'Введите название.' : '' }}</p>
        </div>
        <fieldset class="field" :disabled="locked" aria-describedby="h-sv-form">
          <legend>Анкета перед тестами</legend>
          <p id="h-sv-form" class="hint">{{ locked ? 'В опросе уже есть ответы, поэтому анкета в нём не меняется.' : 'Анкету заполняют до начала тестирования. В анкетах студентов и пациентов спрашиваются ФИО и дата рождения, возраст считается по дате.' }}</p>
          <!-- Краткая анкета – только у опросов, созданных до шаблонов. -->
          <label v-for="x in forms.filter(y => y.code !== 'BASE' || form.form === 'BASE')" :key="x.code" class="pick"><input v-model="form.form" type="radio" name="sv-form" :value="x.code"><span>{{ x.title }}<template v-if="formSize(x.code)">, {{ formSize(x.code) }}</template></span></label>
        </fieldset>
        <fieldset class="field" :disabled="locked" aria-describedby="h-sv-tests e-sv-tests">
          <legend>Тесты</legend>
          <p id="h-sv-tests" class="hint">
            <template v-if="locked">В опросе уже есть ответы, поэтому тесты в нём не меняются: ответы считаются по тем вопросам и ключу, на которые отвечали. Для другой анкеты или другого набора тестов создайте новый опрос.</template>
            <template v-else>Испытуемый пройдёт их в том порядке, в котором вы их отметите.<template v-if="editing?.open"> Если кто-то проходит опрос прямо сейчас, после смены анкеты или тестов его ответы не сохранятся.</template></template>
          </p>
          <label v-for="t in choices" :key="t.code" class="pick"><input v-model="form.tests" type="checkbox" name="sv-tests" :value="t.code"><span>{{ t.title }}, вопросов: {{ t.items.length }}</span><b v-if="form.tests.length > 1 && form.tests.includes(t.code)">{{ form.tests.indexOf(t.code) + 1 }}-й</b></label>
          <p id="e-sv-tests" class="err" role="alert">{{ tried && !form.tests.length ? 'Отметьте хотя бы один тест.' : '' }}</p>
        </fieldset>
        <div class="actions">
          <button type="submit">{{ editing ? 'Сохранить' : 'Создать опрос' }}</button>
          <button type="button" class="ghost" @click="close">Отмена</button>
        </div>
      </form>
    </Sheet>
  </section>
</template>
