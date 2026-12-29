import { onBeforeUnmount, ref } from 'vue'

/** True while there is room for a detail panel beside the list. */
export function useWide(query = '(min-width: 1240px)') {
  const media = window.matchMedia(query)
  const wide = ref(media.matches)
  const update = () => { wide.value = media.matches }
  media.addEventListener('change', update)
  onBeforeUnmount(() => media.removeEventListener('change', update))
  return wide
}
