<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { isValidCode, newCode, normalizeCode } from '../lib/participant'
import { cloud, repo } from '../lib/store'
import { scoreAll } from '../lib/scoring'
import { scaleName } from '../lib/export'
import type { Answers, Battery, Scores } from '../lib/types'
import CopyText from './CopyText.vue'

// battery не меняется, пока экран открыт: для другого опроса App создаёт компонент заново.
const { battery, closed, preview } = defineProps<{ battery: Battery; closed?: boolean; preview?: boolean }>()
const DRAFT = 'psytest.draft.' + battery.version
const pages = battery.tests.flatMap((test, part) =>
  Array.from({ length: Math.ceil(test.items.length / test.pageSize) }, (_, p) => ({
    test, part, first: p === 0, items: test.items.slice(p * test.pageSize, (p + 1) * test.pageSize),
  })))
const total = battery.tests.reduce((s, t) => s + t.items.length, 0)
const warnings = battery.tests.flatMap(t => t.warning ?? [])
// 5–8 секунд на вопрос
const duration = total <= 36 ? 'до 5 минут' : `${Math.round(total * 0.09)}–${Math.ceil(total * 0.136)} минут`

// step: 0 = согласие, 1 = анкета, 2… = страницы тестов
const blank = () => ({
  step: 0, consent: false, code: '', age: '', fields: {} as Record<string, number>,
  answers: Object.fromEntries(battery.tests.map(t => [t.code, {}])) as Answers,
  startedAt: '', activeSeconds: 0,
})
const s = reactive(blank())
const restored = ref(false)
/** Набор остановлен, а начатых ответов в этом браузере нет */
const blocked = ref(closed)
const scores = ref<Scores>()
const done = ref('')
const sending = ref(false)
const failed = ref(false)
const tried = ref(false)
const root = ref<HTMLElement>()

const page = computed(() => pages[s.step - 2])
const answered = computed(() => Object.values(s.answers).reduce((n, a) => n + Object.keys(a).length, 0))
const last = computed(() => s.step === pages.length + 1)

const errors = computed(() => {
  const e: Record<string, string> = {}
  if (s.step === 0 && !s.consent) e.consent = 'Отметьте согласие, чтобы перейти к анкете.'
  if (s.step === 1) {
    if (s.code && !isValidCode(normalizeCode(s.code))) e.code = 'В коде ошибка. Проверьте его или оставьте поле пустым.'
    if (!/^\d{1,3}$/.test(s.age.trim()) || +s.age < 18 || +s.age > 100) e.age = 'Укажите возраст числом от 18 до 100.'
    for (const f of battery.fields) if (s.fields[f.code] === undefined) e[f.code] = 'Выберите один вариант.'
  }
  if (page.value) for (const i of page.value.items)
    if (s.answers[page.value.test.code]![i.n] === undefined) e['q' + i.n] = 'Выберите ответ.'
  return e
})
const err = (k: string) => (tried.value ? errors.value[k] : undefined)

function save() {
  if (preview) return
  try { localStorage.setItem(DRAFT, JSON.stringify(s)) } catch { /* без хранилища черновик живёт до закрытия вкладки */ }
}
function clearDraft() {
  try { localStorage.removeItem(DRAFT) } catch { /* см. выше */ }
}
watch(s, () => { if (s.step > 0 && !done.value) save() })

let timer = 0
onMounted(() => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) ?? 'null')
    if (d && !preview) { Object.assign(s, d); restored.value = true; blocked.value = false }
  } catch { clearDraft() }
  timer = window.setInterval(() => { if (s.step > 0 && !done.value && !document.hidden) s.activeSeconds++ }, 1000)
})
onUnmounted(() => clearInterval(timer))

async function go(step: number) {
  s.step = step
  tried.value = false
  restored.value = false
  await nextTick()
  scrollTo(0, 0)
  root.value?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
}

async function next() {
  tried.value = true
  if (Object.keys(errors.value).length) {
    await nextTick()
    root.value?.querySelector<HTMLElement>('[data-bad] input')?.focus()
    return
  }
  if (s.step === 0) s.startedAt = new Date().toISOString()
  if (!last.value) return go(s.step + 1)
  if (sending.value) return
  sending.value = true
  failed.value = false
  try {
    const participant = normalizeCode(s.code) || newCode()
    if (preview) scores.value = scoreAll(battery, s.answers)
    else await repo.submit(battery.version, {
      participant, age: +s.age, fields: { ...s.fields }, answers: JSON.parse(JSON.stringify(s.answers)),
      startedAt: s.startedAt, finishedAt: new Date().toISOString(), activeSeconds: s.activeSeconds,
    })
    done.value = participant
    if (!preview) clearDraft()
    await go(0)
  } catch {
    failed.value = true
  } finally {
    sending.value = false
  }
}

/** Чтобы при проверке не отвечать на все вопросы вручную. В рабочей версии есть только в предпросмотре. */
function fillRandom() {
  for (const t of battery.tests) for (const i of t.items)
    s.answers[t.code]![i.n] ??= t.options[Math.floor(Math.random() * t.options.length)]!.value
  go(pages.length + 1)
}

function restart() {
  if (!preview) clearDraft()
  done.value = ''
  scores.value = undefined
  blocked.value = closed
  Object.assign(s, blank())
  go(0)
}
</script>

<template>
  <main ref="root" class="resp">
    <p v-if="preview" class="note">Предпросмотр: ответы не сохраняются. <a href="#admin">Вернуться к тестам</a></p>
    <section v-if="blocked">
      <h1 tabindex="-1">Опрос завершён</h1>
      <p>Новые ответы больше не принимаются. Спасибо за интерес к исследованию.</p>
    </section>

    <section v-else-if="scores" class="finish">
      <h1 tabindex="-1">Проверка подсчёта</h1>
      <p>Испытуемый этого экрана не видит, вместо него будет благодарность и код участника.</p>
      <table v-for="t in battery.tests" :key="t.code">
        <thead><tr><th scope="col">Шкала</th><th scope="col" class="num">Балл</th><th scope="col" class="num">Т-балл</th></tr></thead>
        <tbody>
          <tr v-for="x in t.scales" :key="x.code"><th scope="row">{{ x.short }} {{ scaleName(x) }}</th><td class="num">{{ scores[t.code]!.raw[x.code]!.toLocaleString('ru') }}</td><td class="num">{{ scores[t.code]!.t[x.code]?.toLocaleString('ru') ?? '–' }}</td></tr>
          <tr v-for="x in t.indices" :key="x.code"><th scope="row">{{ x.title }}</th><td class="num">{{ scores[t.code]!.indices[x.code]?.toLocaleString('ru') ?? '–' }}</td><td class="num">–</td></tr>
        </tbody>
      </table>
      <button type="button" class="ghost" @click="restart">Пройти ещё раз</button>
    </section>

    <section v-else-if="done" class="finish">
      <h1 tabindex="-1">Спасибо за участие</h1>
      <p>Ваши ответы сохранены.</p>
      <p class="code"><CopyText :text="done" label="Ваш код участника" /></p>
      <p>Это ваш код участника. Нажмите, чтобы скопировать, и сохраните его: он понадобится, если вас пригласят в другой опрос или пройти этот ещё раз, а также если вы захотите удалить свои ответы.</p>
      <p v-if="warnings.length">Если вам сейчас тяжело или появляются мысли причинить себе вред, не оставайтесь с этим наедине: поговорите с близким человеком, позвоните на местную линию психологической помощи, а при угрозе жизни – по номеру 112.</p>
      <button v-if="!cloud" type="button" class="ghost" @click="restart">Пройти ещё раз (только в прототипе)</button>
    </section>

    <form v-else novalidate @submit.prevent="next">
      <div v-if="page" class="progress">
        <progress :value="answered" :max="total" aria-label="Отвечено вопросов">{{ answered }}</progress>
        <span>{{ answered }} из {{ total }}</span>
      </div>
      <p v-if="restored" class="note">Мы сохранили ваши ответы, можно продолжить. <button type="button" class="link" @click="restart">Начать заново</button></p>

      <template v-if="s.step === 0">
        <h1 tabindex="-1">Психологическое исследование</h1>
        <p class="lead">{{ battery.tests.length > 1 ? `Короткая анкета и опросники, их ${battery.tests.length}.` : 'Короткая анкета и опросник.' }} Всего вопросов: {{ total }}, обычно это занимает {{ duration }}.</p>
        <ul class="facts">
          <li v-for="w in warnings" :key="w">{{ w }}</li>
          <li>Участвовать могут только совершеннолетние.</li>
          <li>Мы не спрашиваем имя, телефон и почту. Вместо них вы получите код участника.</li>
          <li>Ответы видит только исследовательская группа. Публикуются лишь обобщённые результаты.</li>
          <li>Участие добровольное: страницу можно закрыть в любой момент до отправки.</li>
          <li>Незаконченные ответы хранятся в этом браузере, к ним можно вернуться.</li>
        </ul>
        <div class="field" :data-bad="err('consent') ? '' : undefined">
          <label class="check">
            <input id="consent" v-model="s.consent" type="checkbox" required :aria-invalid="!!err('consent')" aria-describedby="e-consent">
            <span>Согласен на участие в исследовании</span>
          </label>
          <p id="e-consent" class="err" role="alert">{{ err('consent') }}</p>
        </div>
      </template>

      <template v-else-if="s.step === 1">
        <h1 tabindex="-1">О вас</h1>
        <div class="field" :data-bad="err('age') ? '' : undefined">
          <label for="age">Возраст, полных лет</label>
          <input id="age" v-model="s.age" class="short" inputmode="numeric" autocomplete="off" required :aria-invalid="!!err('age')" aria-describedby="e-age">
          <p id="e-age" class="err" role="alert">{{ err('age') }}</p>
        </div>
        <fieldset v-for="f in battery.fields" :key="f.code" class="field" :data-bad="err(f.code) ? '' : undefined" :aria-describedby="'e-' + f.code">
          <legend>{{ f.title }}</legend>
          <div class="opts wrap">
            <label v-for="o in f.options" :key="o.value" class="opt">
              <input v-model="s.fields[f.code]" type="radio" :name="f.code" :value="o.value" required><span>{{ o.label }}</span>
            </label>
          </div>
          <p :id="'e-' + f.code" class="err" role="alert">{{ err(f.code) }}</p>
        </fieldset>
        <div class="field" :data-bad="err('code') ? '' : undefined">
          <label for="code">Код участника, если вы уже проходили наши опросы</label>
          <input id="code" v-model="s.code" class="short" maxlength="8" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" :aria-invalid="!!err('code')" aria-describedby="h-code e-code">
          <p id="h-code" class="hint">В первый раз оставьте поле пустым: код появится в конце.</p>
          <p id="e-code" class="err" role="alert">{{ err('code') }}</p>
        </div>
      </template>

      <template v-else-if="page">
        <p v-if="battery.tests.length > 1" class="part">Часть {{ page.part + 1 }} из {{ battery.tests.length }}</p>
        <h1 tabindex="-1">{{ page.test.publicTitle }}</h1>
        <template v-if="page.first"><p v-for="p in page.test.instruction" :key="p">{{ p }}</p></template>
        <p v-else-if="page.test.reminder" class="lead">{{ page.test.reminder }}</p>
        <fieldset v-for="i in page.items" :key="page.test.code + i.n" class="q" :data-bad="err('q' + i.n) ? '' : undefined" :aria-describedby="'e-q' + i.n">
          <legend><span class="num">{{ i.n }}.</span> {{ i.text }}</legend>
          <div class="opts" :style="{ '--n': page.test.options.length > 5 ? 1 : page.test.options.length }">
            <label v-for="o in page.test.options" :key="o.value" class="opt">
              <input v-model="s.answers[page.test.code]![i.n]" type="radio" :name="page.test.code + i.n" :value="o.value" required><span>{{ o.label }}</span>
            </label>
          </div>
          <p :id="'e-q' + i.n" class="err" role="alert">{{ err('q' + i.n) }}</p>
        </fieldset>
      </template>

      <p v-if="failed" class="err" role="alert">Не удалось отправить ответы. Они сохранены в браузере, попробуйте ещё раз.</p>
      <div class="actions">
        <button v-if="s.step > 0" type="button" class="ghost" @click="go(s.step - 1)">Назад</button>
        <button type="submit" :disabled="sending">{{ s.step === 0 ? 'Перейти к анкете' : last ? 'Отправить ответы' : 'Далее' }}</button>
      </div>
      <p v-if="page && !last && (preview || !cloud)" class="skip"><button type="button" class="link" @click="fillRandom">Заполнить остальное случайно и перейти в конец (только для проверки)</button></p>
    </form>
  </main>
</template>
