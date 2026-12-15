<script lang="ts">
import { ref } from 'vue'

// Вне компонента: после просмотра теста глазами испытуемого кабинет откроется на том же месте.
const tab = ref<'data' | 'charts' | 'surveys' | 'tests'>('data')
const surveyId = ref('')
</script>

<script setup lang="ts">
import { computed, nextTick, onErrorCaptured, onMounted, onUnmounted, reactive, watch } from 'vue'
import { batteryOf } from '../lib/battery'
import { ageMode, cleanValues, fieldKind, formProblems, forResearcher, forRespondent, noteKey, picked as pickedOf, showValue, textMax } from '../lib/fields'
import { longTable, scaleName, toCsv, workbook } from '../lib/export'
import { KEY } from '../lib/repo'
import { entriesOf, kindOf, optionsOf } from '../lib/scoring'
import { confirm } from '../lib/confirm'
import { wait } from '../lib/motion'
import { notify } from '../lib/toast'
import { auth, cloud, repo } from '../lib/store'
import { saveFile } from '../lib/saveFile'
import type { Battery, Config, Field, FieldOption, ResponseRow, Test } from '../lib/types'
import Analytics from './Analytics.vue'
import Confirm from './Confirm.vue'
import Profile from './Profile.vue'
import Surveys from './Surveys.vue'
import Tests from './Tests.vue'
import Toasts from './Toasts.vue'

const PAGE = 20
const rows = ref<ResponseRow[]>([])
const config = ref<Config>()
// Третье значение – короткое название для телефона.
const tabs = [['data', 'Ответы', ''], ['charts', 'Графики', ''], ['surveys', 'Опросы и ссылки', 'Опросы'], ['tests', 'Тесты', '']] as const
const f = reactive({ q: '', wave: '', sex: '', edu: '', from: '', to: '' })
const sort = reactive({ key: 'date', dir: -1 })
const pageNo = ref(0)
const unit = ref<'raw' | 't'>('raw')
const open = ref<ResponseRow>()
/** Отмеченные прохождения. Удаляются только те из них, что видны при текущих фильтрах. */
const picked = reactive(new Set<string>())
/** Прохождения, которые сейчас плавно исчезают перед удалением. */
const fading = reactive(new Set<string>())
const dialog = ref<HTMLDialogElement>()

const failure = (e: unknown) => notify('Не получилось: ' + (e instanceof Error ? e.message : String(e)), true)
async function reload() {
  try {
    const c = await repo.config()
    rows.value = await repo.list()
    if (!c.surveys.some(s => s.id === surveyId.value)) surveyId.value = c.surveys[0]?.id || ''
    config.value = c
  } catch (e) { failure(e) }
}
// Ошибки сохранения в разделах опросов и тестов (нет связи, истёк вход) показываем в строке состояния.
onErrorCaptured(e => { failure(e); return false })
// В демо тест и кабинет могут быть открыты в разных вкладках одного браузера.
const other = (e: StorageEvent) => { if (e.key === KEY) reload() }
onMounted(() => { reload(); if (!cloud) addEventListener('storage', other) })
onUnmounted(() => removeEventListener('storage', other))

const battery = computed<Battery>(() => {
  const s = config.value?.surveys.find(x => x.id === surveyId.value)
  return s ? batteryOf(config.value!, s) : { version: '', fields: [], tests: [] }
})
/** Вопросы анкеты опроса: пол и образование есть не в каждой анкете, возраст – не в каждом опросе. */
const fieldOf = (code: string) => battery.value.fields.find(x => x.code === code && x.options)
const hasAge = computed(() => ageMode(battery.value.fields) !== 'none')
/** Т-баллы есть только у шкал с нормами. */
const normed = computed(() => battery.value.tests.some(t => t.scales.some(s => s.norm)))
// В опросе без норм показываем сырые баллы, даже если раньше выбрали Т-баллы.
watch(normed, n => { if (!n) unit.value = 'raw' })
async function changed(text: string) {
  await reload()
  notify(text)
}
function choose() {
  clear()
  picked.clear()
  Object.assign(sort, { key: 'date', dir: -1 })
  pageNo.value = 0
}
function results(id: string) {
  surveyId.value = id
  tab.value = 'data'
  choose()
}

const option = (code: string, v: unknown) => fieldOf(code)?.options!.find(o => o.value === v)?.label ?? ''
const options = (code: string) => fieldOf(code)?.options ?? []
interface Col { key: string; title: string; hint?: string; num?: boolean; get: (r: ResponseRow) => string | number; show?: (r: ResponseRow) => string }
const cols = computed<Col[]>(() => [
  { key: 'wave', title: 'Замер', num: true, get: r => r.wave },
  { key: 'date', title: 'Дата', get: r => r.finishedAt, show: r => new Date(r.finishedAt).toLocaleString('ru', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) },
  { key: 'time', title: 'Время', num: true, get: r => r.activeSeconds, show: r => clock(r.activeSeconds) },
  ...(battery.value.fields.some(x => x.code === 'FIO') ? [{ key: 'fio', title: 'ФИО', get: (r: ResponseRow) => String(r.fields.FIO ?? '') }] : []),
  ...(fieldOf('SEX') ? [{ key: 'sex', title: 'Пол', get: (r: ResponseRow) => option('SEX', r.fields.SEX) }] : []),
  ...(hasAge.value ? [{ key: 'age', title: 'Возраст', num: true, get: (r: ResponseRow) => r.age ?? -1, show: (r: ResponseRow) => String(r.age ?? '–') }] : []),
  ...(fieldOf('EDU') ? [{ key: 'edu', title: 'Образование', get: (r: ResponseRow) => option('EDU', r.fields.EDU) }] : []),
  ...battery.value.tests.flatMap(t => t.scales.map(s => ({ key: `${t.code}.${s.code}`, title: s.short, hint: `${t.title}: ${scaleName(s)}`, num: true, get: (r: ResponseRow) => r.scores[t.code]![unit.value][s.code] ?? -1e9, show: (r: ResponseRow) => ru(r.scores[t.code]![unit.value][s.code], unit.value === 't' ? 0 : 2) }))),
])
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const ru = (v: number | null | undefined, d = 2) => (v == null ? '–' : v.toLocaleString('ru', { maximumFractionDigits: d }))

const own = computed(() => rows.value.filter(r => r.survey === battery.value.version))
const filtered = computed(() => own.value.filter(r =>
  (!f.q || r.participant.includes(f.q.trim().toUpperCase())) &&
  (!f.wave || r.wave === +f.wave) && (!f.sex || r.fields.SEX === +f.sex) && (!f.edu || r.fields.EDU === +f.edu) &&
  (!f.from || (r.age ?? -1) >= +f.from) && (!f.to || (r.age !== null && r.age <= +f.to))))
const waves = computed(() => [...new Set(own.value.map(r => r.wave))].sort())
const collator = new Intl.Collator('ru')
const sorted = computed(() => {
  const get = sort.key === 'id' ? (r: ResponseRow) => r.participant : cols.value.find(c => c.key === sort.key)!.get
  return [...filtered.value].sort((a, b) => {
    const x = get(a), y = get(b)
    return sort.dir * (typeof x === 'number' ? x - (y as number) : collator.compare(x, y as string))
  })
})
const pageCount = computed(() => Math.max(1, Math.ceil(sorted.value.length / PAGE)))
const current = computed(() => Math.min(pageNo.value, pageCount.value - 1))
const shown = computed(() => sorted.value.slice(current.value * PAGE, (current.value + 1) * PAGE))
const people = computed(() => new Set(filtered.value.map(r => r.participant)).size)
const active = computed(() => Object.values(f).some(Boolean))
const chosen = computed(() => filtered.value.filter(r => picked.has(r.id)))
const chosenPeople = computed(() => new Set(chosen.value.map(r => r.participant)).size)
const allPicked = computed(() => !!filtered.value.length && chosen.value.length === filtered.value.length)
// Общая галочка: если что-то отмечено – снимает все отметки, иначе отмечает все найденные.
async function pickAll(e: Event) {
  if (chosen.value.length) picked.clear()
  else for (const r of filtered.value) picked.add(r.id)
  // Браузер сам переключил галочку, а Vue не обновит её, если вычисленное значение не изменилось.
  await nextTick()
  const box = e.target as HTMLInputElement
  box.checked = allPicked.value
  box.indeterminate = !!chosen.value.length && !allPicked.value
}
const plural = new Intl.PluralRules('ru')
const passes = (n: number) => ({ one: 'прохождение', few: 'прохождения' } as Record<string, string>)[plural.select(n)] ?? 'прохождений'
const pick = (id: string) => (picked.has(id) ? picked.delete(id) : picked.add(id))
// Отметки на строках, скрытых фильтром, снимаются, чтобы потом не удалить их незаметно.
watch(filtered, list => {
  const seen = new Set(list.map(r => r.id))
  for (const id of picked) if (!seen.has(id)) picked.delete(id)
})

function by(key: string) {
  sort.dir = sort.key === key ? -sort.dir : 1
  sort.key = key
  pageNo.value = 0
}
const aria = (key: string) => (sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined)
const clear = () => Object.assign(f, { q: '', wave: '', sex: '', edu: '', from: '', to: '' })

async function download(kind: 'xlsx' | 'csv') {
  const list = [...filtered.value].sort((a, b) => a.finishedAt.localeCompare(b.finishedAt))
  const data = kind === 'xlsx' ? workbook(battery.value, list) : toCsv(longTable(battery.value, list))
  const r = await saveFile(`results-${battery.value.version}.${kind}`, data)
  notify(r.text, !r.ok)
}
/** Блок исследователя в карточке прохождения: как введено в форму. */
const card = reactive<Record<string, unknown>>({})
const cardTried = ref(false)
const cardSaving = ref(false)
const researcherFields = computed(() => forResearcher(battery.value.fields))
const cardProblems = computed(() => formProblems(researcherFields.value, cleanValues(researcherFields.value, card)))
const cardErr = (k: string) => (cardTried.value ? cardProblems.value[k] : undefined)
const isPicked = (x: Field, o: FieldOption) => pickedOf(x, card[x.code] as never).includes(o.value)
function toggle(x: Field, o: FieldOption, on: boolean) {
  const cur = Array.isArray(card[x.code]) ? (card[x.code] as number[]) : []
  const only = (v: number) => !!x.options?.find(y => y.value === v)?.only
  card[x.code] = !on ? cur.filter(v => v !== o.value) : o.only ? [o.value] : [...cur.filter(v => !only(v)), o.value]
}
/** Пустой выбор в списке – «не указано». */
const setChoice = (x: Field, v: string) => { if (v === '') delete card[x.code]; else card[x.code] = +v }
async function saveCard() {
  cardTried.value = true
  if (Object.keys(cardProblems.value).length) return
  const r = open.value!, values = cleanValues(researcherFields.value, card)
  cardSaving.value = true
  try {
    await repo.saveResearcher(r.id, values)
    r.researcher = values
    cardTried.value = false
    notify(`Данные исследователя для ${r.participant} сохранены.`)
  } catch (e) { failure(e) } finally { cardSaving.value = false }
}
async function details(r: ResponseRow) {
  for (const k of Object.keys(card)) delete card[k]
  Object.assign(card, r.researcher)
  cardTried.value = false
  open.value = r
  await nextTick()
  dialog.value?.showModal()
}
/** Строки гаснут, пока база удаляет, затем убираются, и остальные плавно смыкаются. */
async function drop(ids: string[]) {
  for (const id of ids) fading.add(id)
  try {
    const [n] = await Promise.all([repo.remove(ids), wait(250)])
    const gone = new Set(ids)
    rows.value = rows.value.filter(r => !gone.has(r.id))
    for (const id of ids) picked.delete(id)
    return n
  } finally {
    for (const id of ids) fading.delete(id)
  }
}
async function remove() {
  const r = open.value!
  if (!await confirm({ title: 'Удалить прохождение?', text: `Участник ${r.participant}, замер ${r.wave}. Восстановить его не получится.` })) return
  dialog.value?.close()
  try { await drop([r.id]) } catch (e) { await reload(); return failure(e) }
  await reload()
  notify('Прохождение удалено.')
}
async function removeMany() {
  const ids = chosen.value.map(r => r.id)
  const ok = await confirm({
    title: `Удалить ${ids.length} ${passes(ids.length)}?`,
    text: `Респондентов: ${chosenPeople.value}. Восстановить ответы не получится.`,
  })
  if (!ok) return
  try {
    const n = await drop(ids)
    await reload()
    notify(n === ids.length ? `Удалено прохождений: ${n}.` : `Удалено прохождений: ${n} из ${ids.length}. Остальные уже были удалены или нет прав, обновите страницу.`)
  } catch (e) {
    // Часть могла удалиться до ошибки: показываем то, что осталось в базе.
    await reload()
    failure(e)
  }
}
async function reset() {
  await repo.reset()
  await reload()
  notify('Исходные демо-ответы восстановлены, ваши тесты и опросы не изменились.')
}
const scalesOf = (t: Test, n: number) => t.scales.filter(s => s.items.some(i => i.n === n)).map(s => s.short).join(', ')
</script>

<template>
  <main class="admin">
    <header>
      <h1>Управление исследованием</h1>
      <div class="actions">
        <template v-if="tab === 'data' || tab === 'charts'">
          <button type="button" :disabled="!filtered.length" @click="download('xlsx')">Скачать Excel</button>
          <button type="button" class="ghost" :disabled="!filtered.length" @click="download('csv')">CSV</button>
        </template>
      </div>
      <!-- Значок и слово; на телефоне остаётся только значок справа от заголовка. -->
      <button v-if="cloud" type="button" class="link out" aria-label="Выйти" title="Выйти" @click="auth.signOut()">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>
        <span>Выйти</span>
      </button>
    </header>
    <div class="tabs" role="group" aria-label="Раздел">
      <button v-for="[k, title, short] in tabs" :key="k" type="button" :aria-pressed="tab === k" @click="tab = k"><template v-if="short"><span class="wide-only">{{ title }}</span><span class="narrow-only">{{ short }}</span></template><template v-else>{{ title }}</template></button>
    </div>

    <template v-if="config">
    <template v-if="tab === 'data' || tab === 'charts'">
    <p v-if="!config.surveys.length" class="empty">Опросов пока нет. Создайте опрос в разделе «Опросы и ссылки», и здесь появятся ответы и графики.</p>
    <template v-else>
    <search class="filters">
      <label class="all">Опрос<select id="f-survey" v-model="surveyId" @change="choose"><option v-for="s in config.surveys" :key="s.id" :value="s.id">{{ s.title }}</option></select></label>
      <label>Код участника<input id="f-q" v-model="f.q" autocomplete="off" spellcheck="false"></label>
      <label>Замер<select id="f-wave" v-model="f.wave"><option value="">Все</option><option v-for="w in waves" :key="w" :value="String(w)">{{ w }}</option></select></label>
      <label v-if="fieldOf('SEX')">Пол<select id="f-sex" v-model="f.sex"><option value="">Все</option><option v-for="o in options('SEX')" :key="o.value" :value="String(o.value)">{{ o.label }}</option></select></label>
      <label v-if="fieldOf('EDU')">Образование<select id="f-edu" v-model="f.edu"><option value="">Все</option><option v-for="o in options('EDU')" :key="o.value" :value="String(o.value)">{{ o.label }}</option></select></label>
      <template v-if="hasAge">
        <label>Возраст от<input id="f-from" v-model="f.from" inputmode="numeric" autocomplete="off"></label>
        <label>до<input id="f-to" v-model="f.to" inputmode="numeric" autocomplete="off"></label>
      </template>
      <p>Выбрано прохождений: <b>{{ filtered.length }}</b>, респондентов: <b>{{ people }}</b>. В файл попадут только они. <button v-if="active" type="button" class="link" @click="clear">Сбросить фильтры</button></p>
    </search>

    <template v-if="tab === 'data'">
      <p class="unit"><label v-if="normed">Баллы по шкалам <select id="f-unit" v-model="unit"><option value="raw">Сырые</option><option value="t">Т-баллы</option></select></label><span v-if="battery.tests.some(t => t.code === 'ISTA')">Цифра в названии шкалы: 1 – конструктивная, 2 – деструктивная, 3 – дефицитарная.</span></p>
      <div class="table" tabindex="0" role="region" aria-label="Таблица ответов">
        <table>
          <thead><tr>
            <th scope="col" :aria-sort="aria('id')"><input type="checkbox" class="pick" :checked="allPicked" :indeterminate="!!chosen.length && !allPicked" :disabled="!filtered.length" :aria-label="chosen.length ? 'Снять все отметки' : 'Отметить все найденные прохождения: ' + filtered.length" :title="chosen.length ? 'Снять все отметки' : 'Отметить все'" @change="pickAll"><button type="button" aria-description="Сортировка" @click="by('id')">Код</button></th>
            <th v-for="c in cols" :key="c.key" scope="col" :class="{ num: c.num }" :aria-sort="aria(c.key)"><button type="button" aria-description="Сортировка" :title="c.hint" @click="by(c.key)">{{ c.title }}</button></th>
          </tr></thead>
          <TransitionGroup tag="tbody" name="row">
            <tr v-for="r in shown" :key="r.id" :class="{ gone: fading.has(r.id) }">
              <th scope="row"><input type="checkbox" class="pick" :checked="picked.has(r.id)" :aria-label="'Отметить ' + r.participant + ', замер ' + r.wave" @change="pick(r.id)"><button type="button" class="link" :aria-label="'Открыть ответы ' + r.participant + ', замер ' + r.wave" @click="details(r)">{{ r.participant }}</button></th>
              <td v-for="c in cols" :key="c.key" :class="{ num: c.num }">{{ c.show ? c.show(r) : c.get(r) }}</td>
            </tr>
          </TransitionGroup>
        </table>
        <p v-if="!shown.length" class="empty">{{ own.length ? 'По этим фильтрам ничего не найдено.' : 'По этой ссылке пока никто не отвечал.' }}</p>
      </div>
      <div class="pager">
        <button type="button" class="ghost" :disabled="current === 0" @click="pageNo = current - 1">Назад</button>
        <span>Страница {{ current + 1 }} из {{ pageCount }}</span>
        <button type="button" class="ghost" :disabled="current + 1 >= pageCount" @click="pageNo = current + 1">Вперёд</button>
        <button v-if="!cloud" type="button" class="link" @click="reset">Вернуть исходные демо-ответы</button>
      </div>
    </template>

    <Analytics v-else :key="battery.version" :battery="battery" :rows="filtered" :wave-chosen="!!f.wave" />
    </template>
    </template>

    <Surveys v-else-if="tab === 'surveys'" :config="config" :rows="rows" @changed="changed" @results="results" />
    <Tests v-else :config="config" :rows="rows" @changed="changed" />
    </template>

    <dialog ref="dialog" aria-labelledby="d-title" @close="open = undefined">
      <template v-if="open">
        <header><h2 id="d-title">{{ open.participant }}, замер {{ open.wave }}</h2><button type="button" class="ghost" @click="dialog?.close()">Закрыть</button></header>
        <p>Время заполнения {{ clock(open.activeSeconds) }}.<template v-if="open.age !== null"> Возраст {{ open.age }}.</template></p>
        <section v-if="forRespondent(battery.fields).length" class="form-answers">
          <h3>Анкета</h3>
          <dl>
            <template v-for="x in forRespondent(battery.fields)" :key="x.code"><dt>{{ x.title }}</dt><dd>{{ showValue(x, open.fields) || '–' }}</dd></template>
          </dl>
        </section>
        <form v-if="researcherFields.length" class="form-answers card" novalidate @submit.prevent="saveCard">
          <h3>Заполняет исследователь</h3>
          <template v-for="(x, k) in researcherFields" :key="x.code">
            <p v-if="x.group && x.group !== researcherFields[k - 1]?.group" class="group">{{ x.group }}</p>
            <fieldset v-if="fieldKind(x) === 'multi'" class="field" :data-bad="cardErr(x.code) ? '' : undefined">
              <legend>{{ x.title }}</legend>
              <label v-for="o in x.options" :key="o.value" class="pick"><input type="checkbox" :checked="isPicked(x, o)" @change="toggle(x, o, ($event.target as HTMLInputElement).checked)"><span>{{ o.label }}</span></label>
              <p class="err" role="alert">{{ cardErr(x.code) }}</p>
            </fieldset>
            <div v-else class="field" :data-bad="cardErr(x.code) ? '' : undefined">
              <label :for="'c-' + x.code">{{ x.title }}</label>
              <select v-if="fieldKind(x) === 'choice'" :id="'c-' + x.code" :value="card[x.code] === undefined ? '' : String(card[x.code])" @change="setChoice(x, ($event.target as HTMLSelectElement).value)">
                <option value="">Не указано</option>
                <option v-for="o in x.options" :key="o.value" :value="String(o.value)">{{ o.label }}</option>
              </select>
              <input v-else-if="fieldKind(x) === 'number'" :id="'c-' + x.code" v-model="card[x.code]" class="short" :inputmode="x.integer ? 'numeric' : 'decimal'" autocomplete="off" :aria-invalid="!!cardErr(x.code)" :aria-describedby="'ce-' + x.code">
              <input v-else :id="'c-' + x.code" v-model="card[x.code]" type="text" :maxlength="textMax(x)" autocomplete="off" :aria-invalid="!!cardErr(x.code)" :aria-describedby="'ce-' + x.code">
              <p v-if="x.hint" class="hint">{{ x.hint }}</p>
              <p :id="'ce-' + x.code" class="err" role="alert">{{ cardErr(x.code) }}</p>
            </div>
            <template v-for="o in x.options ?? []" :key="'n' + o.value">
              <div v-if="o.specify && isPicked(x, o)" class="field">
                <label :for="'c-' + noteKey(x.code, o.value)">{{ x.title }}: {{ o.specify.toLowerCase() }}</label>
                <input :id="'c-' + noteKey(x.code, o.value)" v-model="card[noteKey(x.code, o.value)]" type="text" :maxlength="textMax()" autocomplete="off">
              </div>
            </template>
          </template>
          <div class="actions"><button type="submit" :disabled="cardSaving">Сохранить данные исследователя</button></div>
        </form>
        <section v-for="t in battery.tests" :key="t.code">
          <h3>{{ t.title }}</h3>
          <Profile v-if="t.scales.some(x => x.norm)" :test="t" :series="[{ label: open.participant, color: 'var(--s1)', t: open.scores[t.code]!.t }]" />
          <div v-for="i in t.items.filter(x => kindOf(x) !== 'choice')" :key="'o' + i.n" class="said">
            <h4>{{ i.text }}</h4>
            <p v-if="kindOf(i) === 'text'">{{ open.answers[t.code]![i.n] }}</p>
            <ol v-else><li v-for="(e, k) in entriesOf(open.answers[t.code]![i.n])" :key="k">{{ e.text }}<b v-if="e.rate" class="mark" :title="i.list?.rate?.options.find(o => o.value === e.rate)?.label">{{ e.rate }}</b></li></ol>
          </div>
          <table>
            <thead><tr><th scope="col">Шкала</th><th scope="col" class="num">Балл</th><th v-if="t.scales.some(x => x.norm)" scope="col" class="num">Т-балл</th></tr></thead>
            <tbody>
              <tr v-for="s in t.scales" :key="s.code"><th scope="row">{{ s.short }} {{ scaleName(s) }}</th><td class="num">{{ ru(open.scores[t.code]!.raw[s.code]) }}</td><td v-if="t.scales.some(x => x.norm)" class="num">{{ ru(open.scores[t.code]!.t[s.code]) }}</td></tr>
              <tr v-for="i in t.indices" :key="i.code"><th scope="row">{{ i.title }}</th><td class="num">{{ ru(open.scores[t.code]!.indices[i.code]) }}</td><td v-if="t.scales.some(x => x.norm)" class="num">–</td></tr>
            </tbody>
          </table>
          <details v-if="t.items.some(x => kindOf(x) === 'choice')">
            <summary>Ответы по пунктам для ручной сверки</summary>
            <ol><template v-for="i in t.items" :key="i.n"><li v-if="kindOf(i) === 'choice'" :value="i.n">{{ i.text }} <b>{{ optionsOf(t, i).find(o => o.value === open!.answers[t.code]![i.n])?.label }}</b><template v-if="scalesOf(t, i.n)"> ({{ scalesOf(t, i.n) }})</template></li></template></ol>
          </details>
        </section>
        <div class="danger">
          <button type="button" class="ghost" @click="remove">Удалить прохождение</button>
        </div>
      </template>
    </dialog>
    <Confirm />
    <!-- Внизу экрана поверх страницы: сообщения и действия с отмеченными, таблица от них не сдвигается. -->
    <div class="dock">
      <Toasts />
      <Transition name="rise">
        <div v-if="tab === 'data' && chosen.length" class="bulk" role="group" aria-label="Отмеченные прохождения">
          <span>Отмечено прохождений: <b>{{ chosen.length }}</b>, респондентов: <b>{{ chosenPeople }}</b>.</span>
          <button type="button" class="ghost" @click="removeMany">Удалить отмеченные</button>
        </div>
      </Transition>
    </div>
  </main>
</template>
