<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { linkTo } from '../lib/clipboard'
import { confirm } from '../lib/confirm'
import { grow, shrink } from '../lib/motion'
import { repo } from '../lib/store'
import type { Config, ResponseRow } from '../lib/types'
import CopyText from './CopyText.vue'
import Sheet from './Sheet.vue'

const props = defineProps<{ config: Config; rows: ResponseRow[] }>()
const emit = defineEmits<{ changed: [message: string]; results: [id: string] }>()

const form = reactive({ title: '', tests: [] as string[] })
const tried = ref(false)
const adding = ref(false)
const root = ref<HTMLElement>()
const name = (code: string) => props.config.tests.find(t => t.code === code)?.title ?? code
const list = computed(() => props.config.surveys.map(s => ({ ...s, n: props.rows.filter(r => r.survey === s.id).length })))

async function run(action: Promise<unknown>, message: string) {
  await action
  emit('changed', message)
}
async function removeSurvey(s: { id: string; title: string }) {
  if (await confirm({ title: `Удалить опрос «${s.title}»?`, text: `Ссылка с окончанием ${s.id} перестанет открываться. Ответов в опросе нет.` })) await run(repo.removeSurvey(s.id), `Опрос «${s.title}» удалён.`)
}
function start() {
  Object.assign(form, { title: '', tests: [] })
  tried.value = false
  adding.value = true
}
async function close() {
  const dirty = form.title.trim() || form.tests.length
  if (!dirty || await confirm({ title: 'Закрыть без сохранения?', text: 'Введённое в форму не сохранится.', ok: 'Закрыть без сохранения', cancel: 'Продолжить' })) adding.value = false
}
async function create() {
  tried.value = true
  if (!form.title.trim() || !form.tests.length) return root.value?.querySelector<HTMLElement>(form.title.trim() ? '[type=checkbox]' : '#sv-title')?.focus()
  const s = await repo.addSurvey(form.title.trim(), form.tests)
  adding.value = false
  emit('changed', `Опрос «${s.title}» создан, его ссылка заканчивается на ${s.id}.`)
}
</script>

<template>
  <section class="surveys">
    <div class="head">
      <p>У каждого опроса своя ссылка, в нём один тест или несколько подряд. Испытуемый ничего не выбирает и видит только тесты по своей ссылке.</p>
      <button type="button" @click="start">Добавить опрос</button>
    </div>

    <TransitionGroup :css="false" @enter="grow" @leave="shrink">
    <article v-for="s in list" :key="s.id">
      <h2>{{ s.title }}</h2>
      <p class="url"><CopyText :text="linkTo('#t/' + s.id)" :label="'Ссылка на опрос ' + s.title" /></p>
      <ol><li v-for="c in s.tests" :key="c">{{ name(c) }}</li></ol>
      <p class="state"><span>{{ s.open ? 'Набор идёт' : 'Набор остановлен' }}</span><span>Прохождений: {{ s.n }}</span></p>
      <div class="actions">
        <a class="button" :href="'#t/' + s.id" :aria-label="'Открыть как испытуемый: ' + s.title">Открыть как испытуемый</a>
        <button type="button" class="ghost" :aria-label="'Ответы: ' + s.title" @click="emit('results', s.id)">Ответы</button>
        <button type="button" class="ghost" :aria-label="(s.open ? 'Остановить набор: ' : 'Возобновить набор: ') + s.title" @click="run(repo.setOpen(s.id, !s.open), s.open ? `Набор в «${s.title}» остановлен. Кто уже начал, сможет закончить.` : `Набор в «${s.title}» возобновлён.`)">{{ s.open ? 'Остановить набор' : 'Возобновить набор' }}</button>
        <button v-if="!s.n" type="button" class="ghost" :aria-label="'Удалить опрос ' + s.title" @click="removeSurvey(s)">Удалить</button>
      </div>
    </article>
    </TransitionGroup>

    <Sheet :open="adding" title="Новый опрос" @dismiss="close">
      <form ref="root" novalidate @submit.prevent="create">
        <div class="field" :data-bad="tried && !form.title.trim() ? '' : undefined">
          <label for="sv-title">Название, его видит только исследователь</label>
          <input id="sv-title" v-model="form.title" autocomplete="off" autofocus required :aria-invalid="tried && !form.title.trim()" aria-describedby="e-sv-title">
          <p id="e-sv-title" class="err" role="alert">{{ tried && !form.title.trim() ? 'Введите название.' : '' }}</p>
        </div>
        <fieldset class="field" aria-describedby="h-sv-tests e-sv-tests">
          <legend>Тесты</legend>
          <p id="h-sv-tests" class="hint">Испытуемый пройдёт их в том порядке, в котором вы их отметите.</p>
          <label v-for="t in config.tests" :key="t.code" class="pick"><input v-model="form.tests" type="checkbox" name="sv-tests" :value="t.code"><span>{{ t.title }}, вопросов: {{ t.items.length }}</span><b v-if="form.tests.length > 1 && form.tests.includes(t.code)">{{ form.tests.indexOf(t.code) + 1 }}-й</b></label>
          <p id="e-sv-tests" class="err" role="alert">{{ tried && !form.tests.length ? 'Отметьте хотя бы один тест.' : '' }}</p>
        </fieldset>
        <div class="actions">
          <button type="submit">Создать опрос</button>
          <button type="button" class="ghost" @click="close">Отмена</button>
        </div>
      </form>
    </Sheet>
  </section>
</template>
