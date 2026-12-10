<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from 'vue'
import Gate from './components/Gate.vue'
import Respondent from './components/Respondent.vue'
import { fields } from './lib/battery'
import { cloud, repo } from './lib/store'
import type { Battery } from './lib/types'

// #admin – кабинет, #t/код – ссылка опроса, #test – общая ссылка, #preview/код – предпросмотр теста
type View = { admin: true } | { key: string; battery?: Battery; closed?: boolean; preview?: boolean; offline?: boolean }
const view = shallowRef<View>()

async function sync() {
  const [, kind, id = ''] = /^#(\w+)\/?(\w*)$/.exec(location.hash) ?? []
  if (kind === 'admin') view.value = { admin: true }
  else if (kind === 'preview') {
    // В рабочей версии тесты видит только вошедший исследователь.
    const test = await repo.config().then(c => c.tests.find(t => t.code === id), () => undefined)
    view.value = { key: location.hash, preview: true, battery: test && { version: '', fields, tests: [test] } }
  } else {
    const own = kind === 't'
    try {
      const survey = await repo.survey(own ? id : undefined)
      // Общая ссылка сразу ведёт на адрес опроса: если её переключат, начавший человек после обновления страницы останется в своём опросе.
      if (!own && survey) try { history.replaceState(null, '', '#t/' + survey.battery.version) } catch { /* опрос откроется и без смены адреса */ }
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
      <a href="#test" :aria-current="view && !('admin' in view) ? 'page' : undefined">Респондент</a>
      <a href="#admin" :aria-current="view && 'admin' in view ? 'page' : undefined">Исследователь</a>
    </div>
  </nav>
  <template v-if="view">
    <Gate v-if="'admin' in view" />
    <Respondent v-else-if="view.battery" :key="view.key" :battery="view.battery" :closed="view.closed" :preview="view.preview" />
    <main v-else-if="view.offline" class="resp"><h1>Опрос не загрузился</h1><p>Проверьте подключение к интернету и обновите страницу.</p></main>
    <main v-else class="resp"><h1>Опрос не найден</h1><p>Проверьте ссылку или попросите исследователя прислать её ещё раз.</p></main>
  </template>
</template>
