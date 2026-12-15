<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { dateRefusal, dateText, dateTyping, dateValue } from '../lib/fields'

// Обычное поле вместо календаря: год рождения в календаре искать долго, а набрать восемь цифр быстро.
// Наружу отдаёт ГГГГ-ММ-ДД, недописанную дату – как введена: проверка анкеты скажет, что не так.
const model = defineModel<unknown>()
/** Почему последняя цифра не принята; пустая строка – принята. */
const emit = defineEmits<{ refused: [reason: string] }>()
const text = ref(dateText(model.value))
watch(model, v => { if (v !== dateValue(text.value)) text.value = dateText(v) })

async function input(e: Event) {
  const el = e.target as HTMLInputElement, { inputType, data } = e as InputEvent
  if (inputType?.startsWith('delete')) {
    text.value = el.value
    emit('refused', '')
  } else {
    // В середине точки не расставляются, иначе они мешали бы исправлять.
    const caret = el.selectionStart ?? el.value.length, atEnd = caret === el.value.length
    const next = atEnd ? dateTyping(el.value) : el.value
    const reason = dateRefusal(next, atEnd)
    emit('refused', reason ?? '')
    if (reason) {
      el.value = text.value
      const back = atEnd ? text.value.length : Math.max(0, caret - (data?.length ?? 0))
      el.setSelectionRange(back, back)
      return
    }
    text.value = next
  }
  model.value = dateValue(text.value)
  await nextTick()
  if (el.value !== text.value) el.value = text.value
}
/** После правки дата приводится к одному виду. */
function tidy() {
  text.value = dateText(dateValue(text.value))
  emit('refused', '')
}
</script>

<template>
  <input :value="text" type="text" inputmode="numeric" placeholder="ДД.ММ.ГГГГ" autocomplete="bday" @input="input" @blur="tidy">
</template>
