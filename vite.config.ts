import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Прототип собирается в один HTML-файл: его можно открыть или показать без сервера.
export default defineConfig({ plugins: [vue(), viteSingleFile()] })
