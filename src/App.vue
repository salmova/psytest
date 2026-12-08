<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from 'vue'
import Admin from './components/Admin.vue'
import Respondent from './components/Respondent.vue'
import { batteryOf, fields } from './lib/battery'
import { repo } from './lib/repo'
import type { Battery } from './lib/types'

// #admin – кабинет, #t/код – ссылка опроса, #test – общая ссылка, #preview/код – предпросмотр теста
type View = { admin: true } | { key: string; battery?: Battery; closed?: boolean; preview?: boolean }
const view = shallowRef<View>()

async function sync() {
  const [, kind, id = ''] = /^#(\w+)\/?(\w*)$/.exec(location.hash) ?? []
  if (kind === 'admin') view.value = { admin: true }
  else {
    const c = await repo.config()
    if (kind === 'preview') {
      const test = c.tests.find(t => t.code === id)
      view.value = { key: location.hash, preview: true, battery: test && { version: '', fields, tests: [test] } }
    } else {
      const own = kind === 't'
      const survey = c.surveys.find(s => s.id === (own ? id.toLowerCase() : c.main))
      // Общая ссылка сразу ведёт на адрес опроса: если её переключат, начавший человек после обновления страницы останется в своём опросе.
      if (!own && survey) try { history.replaceState(null, '', '#t/' + survey.id) } catch { /* опрос откроется и без смены адреса */ }
      view.value = { key: survey?.id ?? '', battery: survey && batteryOf(c, survey), closed: survey && !survey.open }
    }
  }
  scrollTo(0, 0)
}
onMounted(() => { sync(); addEventListener('hashchange', sync) })
onUnmounted(() => removeEventListener('hashchange', sync))
</script>

<template>
  <nav class="demo" aria-label="Режим прототипа">
    <span>Прототип, данные вымышленные</span>
    <div>
      <a href="#test" :aria-current="view && !('admin' in view) ? 'page' : undefined">Респондент</a>
      <a href="#admin" :aria-current="view && 'admin' in view ? 'page' : undefined">Исследователь</a>
    </div>
  </nav>
  <template v-if="view">
    <Admin v-if="'admin' in view" />
    <Respondent v-else-if="view.battery" :key="view.key" :battery="view.battery" :closed="view.closed" :preview="view.preview" />
    <main v-else class="resp"><h1>Опрос не найден</h1><p>Проверьте ссылку или попросите исследователя прислать её ещё раз.</p></main>
  </template>
</template>
