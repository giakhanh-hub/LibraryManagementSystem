<script setup>
// A password field that can be read back before sending it.
import { Eye, EyeOff } from '@lucide/vue'
import { ref } from 'vue'

defineOptions({ inheritAttrs: false })
const text = defineModel({ type: String, default: '' })
const shown = ref(false)
</script>

<template>
  <div class="secret">
    <input v-model="text" v-bind="$attrs" :type="shown ? 'text' : 'password'" class="input" autocapitalize="none" spellcheck="false" />
    <button type="button" class="btn-icon" :aria-pressed="shown" :aria-label="shown ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'" @click="shown = !shown">
      <component :is="shown ? EyeOff : Eye" :size="18" :stroke-width="1.75" aria-hidden="true" />
    </button>
  </div>
</template>
