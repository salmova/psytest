<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'

/** Окно с формой поверх страницы. Закрытие решает владелец: в форме могут быть несохранённые данные. */
const props = defineProps<{ open: boolean; title: string; wide?: boolean }>()
const emit = defineEmits<{ dismiss: [] }>()
const box = ref<HTMLDialogElement>()
const id = useId()
// Браузер иногда закрывает окно по Esc сам, без события cancel. Тогда открываем его снова и спрашиваем как обычно.
function closed() {
  if (!props.open) return
  box.value?.showModal()
  emit('dismiss')
}

watch(() => props.open, async open => {
  await nextTick()
  if (open && !box.value?.open) box.value?.showModal()
  if (!open && box.value?.open) box.value.close()
}, { immediate: true })
</script>

<template>
  <!-- Esc и крестик только просят закрыть, щелчок мимо окна ничего не делает: так случайно не потерять введённое. -->
  <dialog ref="box" class="sheet" :class="{ wide }" :aria-labelledby="id" @cancel.prevent="emit('dismiss')" @close="closed">
    <header>
      <h2 :id="id">{{ title }}</h2>
      <button type="button" class="close" aria-label="Закрыть" @click="emit('dismiss')">×</button>
    </header>
    <div class="sheet-body"><slot v-if="open" /></div>
  </dialog>
</template>
