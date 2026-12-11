<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref } from 'vue'
import { auth, cloud } from '../lib/store'
import Admin from './Admin.vue'

// В демо кабинет открыт всем. В рабочей версии – только исследователям из таблицы researchers.
const state = ref<'wait' | 'login' | 'denied' | 'ok'>(cloud ? 'wait' : 'ok')
const form = reactive({ email: '', password: '' })
const error = ref('')
const sending = ref(false)

async function resolve(signedIn: boolean) {
  try {
    state.value = !signedIn ? 'login' : (await auth.isResearcher()) ? 'ok' : 'denied'
  } catch {
    state.value = 'login'
    error.value = 'Не удалось связаться с базой. Проверьте интернет и попробуйте ещё раз.'
  }
}

let off: { unsubscribe(): void } | undefined
onMounted(async () => {
  if (!cloud) return
  // Выход в другой вкладке или истёкший вход возвращают к форме.
  off = auth.onChange(s => { if (!s) state.value = 'login' })
  await resolve(!!(await auth.session().catch(() => null)))
})
onUnmounted(() => off?.unsubscribe())

async function signIn() {
  error.value = ''
  if (!form.email.trim() || !form.password) return (error.value = 'Введите почту и пароль.')
  sending.value = true
  try {
    await auth.signIn(form.email.trim(), form.password)
    form.password = ''
    await resolve(true)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <Admin v-if="state === 'ok'" />
  <main v-else-if="state !== 'wait'" class="gate">
    <div v-if="state === 'denied'" class="card">
      <h1>Нет доступа к кабинету</h1>
      <p class="lead">Эта учётная запись не добавлена в исследователи. Попросите администратора добавить её.</p>
      <div class="actions"><button type="button" class="ghost" @click="auth.signOut()">Войти под другой почтой</button></div>
    </div>
    <form v-else class="card" novalidate @submit.prevent="signIn">
      <h1>Вход для исследователя</h1>
      <p class="lead">Здесь ответы участников, графики, опросы и тесты.</p>
      <div class="field">
        <label for="login-email">Почта</label>
        <input id="login-email" v-model="form.email" type="email" autocomplete="username" required>
      </div>
      <div class="field">
        <label for="login-password">Пароль</label>
        <input id="login-password" v-model="form.password" type="password" autocomplete="current-password" required>
      </div>
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <div class="actions"><button type="submit" :disabled="sending">Войти</button></div>
    </form>
  </main>
</template>
