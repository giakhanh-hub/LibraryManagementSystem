// What the browser demo's search model is doing, for the catalogue to show.
import { reactive } from 'vue'

export const modelStatus = reactive({ phase: 'idle', percent: 0 })
