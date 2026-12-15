<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from 'vue'
import Gate from './components/Gate.vue'
import Respondent from './components/Respondent.vue'
import { cloud, repo } from './lib/store'
import type { Battery } from './lib/types'

/** Опрос, который открывает кнопка «Респондент» в демо. */
const DEMO = 'k7m4qx'

// #admin – кабинет, #t/код – ссылка опроса, #preview/код – предпросмотр теста, #try/код – предпросмотр опроса.
// У каждого опроса своя ссылка, общей нет.
type View = { admin: true } | { key: string; battery?: Battery; closed?: boolean; preview?: 'test' | 'survey'; offline?: boolean; noLink?: boolean }
const view = shallowRef<View>()

async function sync() {
  const [, kind, id = ''] = /^#(\w+)\/?(\w*)$/.exec(location.hash) ?? []
  if (kind === 'admin') view.value = { admin: true }
  else if (kind === 'preview') {
    // В рабочей версии тесты видит только вошедший исследователь.
    const test = await repo.config().then(c => c.tests.find(t => t.code === id), () => undefined)
    // Только сам тест: анкета и согласие относятся к опросу, их показывает предпросмотр опроса.
    view.value = { key: location.hash, preview: 'test', battery: test && { version: '', fields: [], tests: [test] } }
  } else if (kind === 'try' && id) {
    // Опрос глазами испытуемого: согласие, анкета и тесты. Ответы не сохраняются, остановка набора не мешает.
    const survey = await repo.survey(id).catch(() => undefined)
    view.value = { key: location.hash, preview: 'survey', battery: survey?.battery }
  } else if (kind !== 't' || !id) view.value = { key: '', noLink: true }
  else {
    try {
      const survey = await repo.survey(id)
      view.value = { key: survey?.battery.version ?? '', battery: survey?.battery, closed: survey ? !survey.open : undefined }
    } catch {
      view.value = { key: '', offline: true }
    }
  }
  scrollTo(0, 0)
}
onMounted(() => { sync(); addEventListener('hashchange', sync) })
onUnmounted(() => removeEventListener('hashchange', sync))
</script>

<template>
  <nav v-if="!cloud" class="demo" aria-label="Режим прототипа">
    <span>Прототип, данные вымышленные</span>
    <div>
      <a :href="'#t/' + DEMO" :aria-current="view && !('admin' in view) ? 'page' : undefined">Респондент</a>
      <a href="#admin" :aria-current="view && 'admin' in view ? 'page' : undefined">Исследователь</a>
    </div>
  </nav>
  <template v-if="view">
    <Gate v-if="'admin' in view" />
    <Respondent v-else-if="view.battery" :key="view.key" :battery="view.battery" :closed="view.closed" :preview="view.preview" />
    <main v-else-if="view.offline" class="resp"><h1>Опрос не загрузился</h1><p>Проверьте подключение к интернету и обновите страницу.</p></main>
    <main v-else-if="view.noLink" class="resp"><h1>Нужна ссылка на опрос</h1><p>Откройте ссылку, которую прислал исследователь. У каждого опроса она своя.</p></main>
    <main v-else class="resp"><h1>Опрос не найден</h1><p>Проверьте ссылку или попросите исследователя прислать её ещё раз.</p></main>
  </template>
</template>
