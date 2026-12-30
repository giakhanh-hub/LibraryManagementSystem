// v-tip="'Sửa'": names an icon button for people who see it; its aria-label names it for the rest.
let box
let timer
let shownAt = 0
let owner

function place(target) {
  const spot = target.getBoundingClientRect()
  const size = box.getBoundingClientRect()
  const left = Math.max(8, Math.min(window.innerWidth - size.width - 8, spot.left + (spot.width - size.width) / 2))
  const top = spot.top - size.height - 6
  box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top < 8 ? spot.bottom + 6 : top)}px)`
}
function show(target) {
  box ??= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'tip' }))
  box.setAttribute('aria-hidden', 'true')
  box.textContent = target.dataset.tip
  // inside a dialog the tip has to be in the dialog to be on top of it
  ;(target.closest('dialog') ?? document.body).append(box)
  place(target)
  box.classList.add('on')
}
function enter(event) {
  owner = event.currentTarget
  clearTimeout(timer)
  // moving along a row of buttons does not wait again
  const next = Date.now() - shownAt < 300
  box?.classList.toggle('now', next)
  timer = setTimeout(show, next ? 0 : 450, owner)
}
function leave() {
  clearTimeout(timer)
  owner = null
  if (!box?.classList.contains('on')) return
  shownAt = Date.now()
  box.classList.remove('on')
}

export const tip = {
  mounted(el, { value }) {
    el.dataset.tip = value
    el.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') enter(event) })
    el.addEventListener('focus', event => { if (el.matches(':focus-visible')) enter(event) })
    for (const name of ['pointerleave', 'blur', 'pointerdown']) el.addEventListener(name, leave)
    el.addEventListener('keydown', event => { if (event.key === 'Escape') leave() })
  },
  updated(el, { value }) { el.dataset.tip = value },
  beforeUnmount(el) { if (el === owner) leave() },
}
