import { createApp } from 'vue'
import App from './App.vue'
import { tip } from './lib/tip'
import router from './router'
import './fonts.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/layout.css'
import './styles/parts.css'

createApp(App).use(router).directive('tip', tip).mount('#app')
