<script setup lang="ts">
import { dismiss, toasts } from '../lib/toast'
</script>

<template>
  <!-- Область всегда на странице, чтобы экранный диктор прочитал каждое новое сообщение. -->
  <div class="toasts" role="status" aria-live="polite">
    <TransitionGroup name="toast">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="{ error: t.error }">
        <span>{{ t.text }}</span>
        <button type="button" class="close" aria-label="Закрыть сообщение" @click="dismiss(t.id)">×</button>
      </div>
    </TransitionGroup>
  </div>
</template>
