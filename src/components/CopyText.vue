<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { copyText } from '../lib/clipboard'

const props = defineProps<{ text: string; label: string }>()
const state = ref<'' | 'ok' | 'bad'>('')
const message = ref('')
let timer = 0
let again = false

async function copy() {
  const ok = await copyText(props.text)
  clearTimeout(timer)
  state.value = ok ? 'ok' : 'bad'
  // Неразрывный пробел через раз: иначе VoiceOver не повторит то же сообщение.
  message.value = (ok ? 'Скопировано' : 'Не удалось скопировать') + (again ? ' ' : '')
  again = !again
  timer = window.setTimeout(() => { state.value = ''; message.value = '' }, 2000)
}
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <span class="copy">
    <button type="button" :aria-label="`${label}: ${text}. Скопировать`" title="Скопировать" @click="copy">
      <span class="text">{{ text }}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path v-if="state === 'ok'" d="M5 12.5l4.5 4.5L19 7.5" />
        <template v-else><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" /></template>
      </svg>
    </button>
    <span class="tip" :class="{ bad: state === 'bad' }" role="status">{{ message }}</span>
  </span>
</template>
