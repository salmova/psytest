<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { blankScale, fromForm, presets, type TestForm } from '../lib/testForm'
import type { Test } from '../lib/types'

const props = defineProps<{ taken: string[]; isNew: boolean }>()
const form = defineModel<TestForm>({ required: true })
const emit = defineEmits<{ save: [test: Test]; cancel: [] }>()

const tried = ref(false)
const ask = ref(false)
const root = ref<HTMLElement>()
const parsed = computed(() => fromForm(form.value, props.taken))
const err = (k: string) => (tried.value ? parsed.value.errors[k] : undefined)
const list = (n: number[]) => (n.length > 15 ? `${n.slice(0, 15).join(', ')} и ещё ${n.length - 15}` : n.join(', '))

async function submit() {
  tried.value = true
  if (!Object.keys(parsed.value.errors).length) return emit('save', parsed.value.test)
  await nextTick()
  root.value?.querySelector<HTMLElement>('[data-bad] :is(input,textarea,button)')?.focus()
}
function preset(e: Event) {
  const text = (e.target as HTMLSelectElement).value
  if (text) form.value.options = text
}
</script>

<template>
  <form ref="root" class="editor" novalidate aria-labelledby="ed-title" @submit.prevent="submit">
    <h2 id="ed-title">{{ isNew ? 'Новый тест' : 'Изменить тест' }}</h2>

    <div class="cols">
      <div class="field" :data-bad="err('title') ? '' : undefined">
        <label for="ed-name">Название для исследователя</label>
        <input id="ed-name" v-model="form.title" autocomplete="off" required :aria-invalid="!!err('title')" aria-describedby="e-ed-name">
        <p id="e-ed-name" class="err" role="alert">{{ err('title') }}</p>
      </div>
      <div class="field" :data-bad="err('publicTitle') ? '' : undefined">
        <label for="ed-public">Заголовок для испытуемого</label>
        <input id="ed-public" v-model="form.publicTitle" autocomplete="off" required :aria-invalid="!!err('publicTitle')" aria-describedby="h-ed-public e-ed-public">
        <p id="h-ed-public" class="hint">Нейтральный, чтобы не подсказывать, что измеряет тест.</p>
        <p id="e-ed-public" class="err" role="alert">{{ err('publicTitle') }}</p>
      </div>
      <div class="field" :data-bad="err('code') ? '' : undefined">
        <label for="ed-code">Код для столбцов Excel</label>
        <input id="ed-code" v-model="form.code" class="short" maxlength="8" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" required :aria-invalid="!!err('code')" aria-describedby="h-ed-code e-ed-code">
        <p id="h-ed-code" class="hint">Например, {{ parsed.test.code || 'T1' }}_{{ '1'.padStart(String(parsed.test.items.length || 10).length, '0') }} – ответ на первый вопрос.</p>
        <p id="e-ed-code" class="err" role="alert">{{ err('code') }}</p>
      </div>
    </div>

    <div class="field">
      <label for="ed-instr">Инструкция для испытуемого</label>
      <textarea id="ed-instr" v-model="form.instruction" rows="4" />
    </div>
    <div class="field">
      <label for="ed-warn">Предупреждение о тяжёлых темах, если они есть</label>
      <input id="ed-warn" v-model="form.warning" autocomplete="off" aria-describedby="h-ed-warn">
      <p id="h-ed-warn" class="hint">Появится в согласии. В конце опроса испытуемый увидит, куда обратиться за помощью.</p>
    </div>

    <div class="field" :data-bad="err('options') ? '' : undefined">
      <label for="ed-opts">Варианты ответа и баллы за них</label>
      <textarea id="ed-opts" v-model="form.options" rows="5" required :aria-invalid="!!err('options')" aria-describedby="h-ed-opts e-ed-opts" />
      <p id="h-ed-opts" class="hint">Каждый с новой строки: балл = подпись. Варианты одинаковые для всех вопросов теста.</p>
      <p id="e-ed-opts" class="err" role="alert">{{ err('options') }}</p>
      <label class="preset">Заменить готовым набором <select id="ed-preset" @change="preset"><option value="">Выберите</option><option v-for="p in presets" :key="p.title" :value="p.text">{{ p.title }}</option></select></label>
    </div>

    <div class="field" :data-bad="err('items') ? '' : undefined">
      <label for="ed-items">Вопросы</label>
      <textarea id="ed-items" v-model="form.items" rows="12" required :aria-invalid="!!err('items')" aria-describedby="h-ed-items e-ed-items" />
      <p id="h-ed-items" class="hint">Вставьте список из Word или Excel, каждый вопрос с новой строки. Номера в начале строк можно оставить. Сейчас вопросов: <b>{{ parsed.test.items.length }}</b>.</p>
      <p id="e-ed-items" class="err" role="alert">{{ err('items') }}</p>
    </div>

    <h3>Шкалы и ключ</h3>
    <p class="hint">Номера вопросов пишутся так: 1, 3, 5–8. Вопрос с двойным весом: 12×2. У обратных вопросов баллы переворачиваются. M и SD нужны для Т-баллов, без них считаются только сырые баллы.</p>
    <fieldset v-for="(s, i) in form.scales" :key="i" class="scale" :data-bad="err('scale' + i) ? '' : undefined" :aria-describedby="'e-scale' + i">
      <legend>Шкала {{ i + 1 }}</legend>
      <label class="w2">Название<input v-model="s.title" :name="'scale-title-' + i" autocomplete="off" required></label>
      <label>Обозначение<input v-model="s.short" :name="'scale-short-' + i" autocomplete="off" maxlength="8"></label>
      <label>Группа, если есть<input v-model="s.kind" :name="'scale-kind-' + i" autocomplete="off"></label>
      <label class="w2">Прямые вопросы<input v-model="s.direct" :name="'scale-direct-' + i" autocomplete="off"></label>
      <label class="w2">Обратные вопросы<input v-model="s.reverse" :name="'scale-reverse-' + i" autocomplete="off"></label>
      <label>M, среднее<input v-model="s.m" :name="'scale-m-' + i" inputmode="decimal" autocomplete="off"></label>
      <label>SD<input v-model="s.sd" :name="'scale-sd-' + i" inputmode="decimal" autocomplete="off"></label>
      <button v-if="form.scales.length > 1" type="button" class="link" :aria-label="`Убрать шкалу ${i + 1}`" @click="form.scales.splice(i, 1)">Убрать шкалу</button>
      <p :id="'e-scale' + i" class="err" role="alert">{{ err('scale' + i) }}</p>
    </fieldset>
    <div :data-bad="err('scales') ? '' : undefined">
      <button type="button" class="ghost" @click="form.scales.push(blankScale())">Добавить шкалу</button>
      <p class="err" role="alert">{{ err('scales') }}</p>
    </div>
    <template v-if="form.indices.length">
      <h3>Индексы из исходного теста</h3>
      <ul><li v-for="(x, i) in form.indices" :key="x.code">{{ x.title }} = {{ x.formula }} <button type="button" class="link" :aria-label="'Убрать индекс ' + x.title" @click="form.indices.splice(i, 1)">Убрать</button></li></ul>
    </template>

    <p v-if="parsed.test.items.length && parsed.unused.length" class="note">Не входят ни в одну шкалу и не влияют на баллы: {{ list(parsed.unused) }}.</p>
    <div class="actions">
      <button type="submit">Сохранить тест</button>
      <button v-if="!ask" type="button" class="ghost" @click="ask = true">Отмена</button>
      <template v-else><span>Введённое не сохранится.</span><button type="button" class="red" @click="emit('cancel')">Закрыть без сохранения</button><button type="button" class="ghost" @click="ask = false">Продолжить</button></template>
    </div>
  </form>
</template>
