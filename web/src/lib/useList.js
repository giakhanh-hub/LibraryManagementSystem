import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { query, request } from '../services/api'

/**
 * List with filters kept in the URL (reload and back work).
 * Arrays are checkbox groups; an empty one is sent as "none".
 */
export function useList(path, defaults) {
  const route = useRoute()
  const router = useRouter()
  const filters = reactive({})
  const data = ref(null)
  const loading = ref(false)
  const error = ref('')
  const errors = ref({})
  let controller

  function fromRoute() {
    const values = {}
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = route.query[key]
      if (Array.isArray(fallback)) values[key] = value === undefined ? [...fallback] : [value].flat().filter(v => v !== 'none')
      else if (typeof fallback === 'boolean') values[key] = value === undefined ? fallback : value === '1'
      else values[key] = typeof value === 'string' ? value : fallback
    }
    values.page = Number(route.query.page) || 1
    values.limit = Number(route.query.limit) === 20 ? 20 : 10
    return values
  }

  function toQuery(values) {
    const result = {}
    for (const [key, value] of Object.entries(values)) {
      const fallback = key === 'page' ? 1 : key === 'limit' ? 10 : defaults[key]
      if (JSON.stringify(value) === JSON.stringify(fallback)) continue
      if (Array.isArray(value)) result[key] = value.length ? [...value] : 'none'
      else if (typeof value === 'boolean') result[key] = value ? '1' : '0'
      else result[key] = String(value)
    }
    return result
  }

  async function load() {
    controller?.abort()
    controller = new AbortController()
    const current = controller
    const applied = fromRoute()
    Object.assign(filters, applied)
    loading.value = true
    error.value = ''
    errors.value = {}
    const params = { ...applied }
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value) && !value.length) params[key] = ['none']
    }
    try {
      const result = await request(path + query(params), { signal: current.signal })
      if (current === controller) data.value = result
    } catch (failure) {
      if (current !== controller || failure.name === 'AbortError') return
      data.value = null
      error.value = failure.message
      errors.value = failure.errors ?? {}
    } finally {
      if (current === controller) loading.value = false
    }
  }

  function go(changes) {
    const target = { query: toQuery({ ...filters, ...changes }) }
    if (JSON.stringify(target.query) === JSON.stringify(route.query)) return load()
    return router.push(target)
  }

  // text filters apply shortly after typing stops
  let typing
  for (const key of ['q', 'book', 'reader'].filter(name => name in defaults)) {
    watch(() => filters[key], value => {
      clearTimeout(typing)
      if (value === (route.query[key] ?? defaults[key])) return
      // a description is sent when it is finished, not while it is typed
      if (filters.mode === 'semantic') return
      typing = setTimeout(() => go({ [key]: value, page: 1 }), 350)
    })
  }

  const path0 = route.path
  watch(() => route.fullPath, () => { if (route.path === path0) load() }, { immediate: true })
  onBeforeUnmount(() => {
    clearTimeout(typing)
    controller?.abort()
  })

  // the first answer has no rows to keep; later ones do
  const filtered = computed(() => Object.keys(toQuery(fromRoute())).some(key => key !== 'page' && key !== 'limit' && key !== 'sort'))
  function clear() {
    clearTimeout(typing)
    go({ ...defaults, page: 1 })
  }

  return {
    filters, data, error, errors, filtered, clear, reload: load,
    loading: computed(() => loading.value && !data.value),
    refreshing: computed(() => loading.value && !!data.value),
    search: () => go({ page: 1 }),
    setPage: page => go({ page }),
    setLimit: limit => go({ limit, page: 1 }),
  }
}
