import { ref } from 'vue'

const root = document.documentElement
export const dark = ref(root.dataset.theme === 'dark')

function paint() {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--surface').trim())
}
export function toggleTheme() {
  dark.value = !dark.value
  if (dark.value) root.dataset.theme = 'dark'
  else delete root.dataset.theme
  paint()
  try {
    localStorage.setItem('theme', dark.value ? 'dark' : 'light')
  } catch { /* the choice lasts until the page is reloaded */ }
}
paint()
