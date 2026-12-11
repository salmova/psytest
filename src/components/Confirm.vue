<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { pending } from '../lib/confirm'

const box = ref<HTMLDialogElement>()
watch(pending, async q => {
  if (!q) return
  await nextTick()
  if (!box.value?.open) box.value?.showModal()
})
function done(yes: boolean) {
  const q = pending.value
  pending.value = undefined
  if (box.value?.open) box.value.close()
  q?.answer(yes)
}
</script>

<template>
  <!-- Отступы у внутреннего блока: так щелчок по самому окну значит щелчок мимо содержимого. Esc и щелчок мимо окна считаются отказом. Фокус сначала на отказе, чтобы случайный Enter ничего не удалил. -->
  <dialog ref="box" class="ask" aria-labelledby="ask-title" aria-describedby="ask-text" @close="done(false)" @click.self="done(false)">
    <div v-if="pending">
      <h2 id="ask-title">{{ pending.title }}</h2>
      <p id="ask-text">{{ pending.text }}</p>
      <div class="actions">
        <button type="button" class="ghost" autofocus @click="done(false)">{{ pending.cancel ?? 'Отмена' }}</button>
        <button type="button" class="red" @click="done(true)">{{ pending.ok ?? 'Удалить' }}</button>
      </div>
    </div>
  </dialog>
</template>
