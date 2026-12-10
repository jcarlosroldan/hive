import {icon} from './icons.js'

const EVENTS = ['click', 'submit', 'input', 'change', 'keydown', 'contextmenu', 'mousedown', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'paste', 'dragover', 'drop', 'scroll', 'load']
const watchers = []
const queued = new Set()
let pressedOutside = false

export const errors = {}

export const state = new Proxy({}, {
	set(target, key, value) {
		if (target[key] === value) return true
		target[key] = value
		for (const [keys, render] of watchers) if (keys.includes(key)) queued.add(render)
		queueMicrotask(flush)
		return true
	}
})

export function watch(keys, render) {
	watchers.push([keys, render])
}

function flush() {
	const renders = [...queued]
	queued.clear()
	renders.forEach(render => render())
}

export class Component {
	constructor(element) {
		this.element = element
		element.component = this
	}

	$(selector) {
		return this.element.querySelector(selector)
	}

	dismiss() {
		$('#modal').close()
	}
}

for (const type of EVENTS) document.addEventListener(type, event => {
	const target = event.target.closest?.(`[data-${type}]`)
	if (!target) return
	if (type === 'submit') event.preventDefault()
	let owner = target
	while (!owner.component) owner = owner.parentElement
	owner.component[target.dataset[type]](target, event)
}, {capture: true, passive: false})

document.addEventListener('click', event => {
	const link = event.target.closest('a[href^="/"]:not([target])')
	if (!link || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return
	event.preventDefault()
	go(link.pathname + link.hash)
})

addEventListener('popstate', route)
$('#modal').addEventListener('pointerdown', event => pressedOutside = outside(event))
$('#modal').addEventListener('click', event => pressedOutside && outside(event) && $('#modal').close())

export function $(selector, root = document) {
	return root.querySelector(selector)
}

export function esc(text) {
	return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export async function api(path, params = {}) {
	const response = await fetch('/api/' + path, {method: 'POST', headers: {Token: localStorage.token || ''}, body: JSON.stringify(params)})
	const data = await response.json()
	if (response.ok) return data
	if (data.error === 'unauthorized') {
		localStorage.clear()
		location.replace('/')
	}
	throw Object.assign(new Error(errors[data.error]?.(...data.args) || 'Something went wrong, try again'), {code: data.error})
}

export function go(path, replace) {
	history[replace ? 'replaceState' : 'pushState'](null, '', path)
	route()
}

export function route() {
	if ($('#modal').open) $('#modal').close()
	state.path = decodeURIComponent(location.pathname.slice(1))
	state.hash = location.hash.slice(1)
}

export async function busy(button, task, scope = button.form || button) {
	button.classList.add('loading')
	scope.inert = true
	try {
		return await task()
	} catch (error) {
		toast(error.message)
	} finally {
		button.classList.remove('loading')
		scope.inert = false
	}
}

export function failure(text) {
	return `<p class="empty">${text}. <button data-click="retry">Try again</button></p>`
}

export function resizePane(handle, event, name, width) {
	const style = document.body.style
	const move = event => style.setProperty('--' + name, Math.round(width(event)) + 'px')
	handle.setPointerCapture(event.pointerId)
	handle.addEventListener('pointermove', move)
	handle.addEventListener('lostpointercapture', () => {
		handle.removeEventListener('pointermove', move)
		localStorage[name + 'Width'] = handle.parentElement.offsetWidth + 'px'
		style.setProperty('--' + name, localStorage[name + 'Width'])
	}, {once: true})
}

export function modal(html, owner, kind = '') {
	const dialog = $('#modal')
	dialog.component = owner
	dialog.className = kind
	dialog.innerHTML = `<button class="icon close" data-click="dismiss" title="Close">${icon('close')}</button>${html}`
	if (!dialog.open) dialog.showModal()
	$('[autofocus]', dialog)?.focus()
}

function outside(event) {
	const box = $('#modal').getBoundingClientRect()
	return event.target === $('#modal') && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
}

export function toast(text, keep) {
	const stack = $('#toast')
	const item = document.createElement('p')
	item.textContent = text
	stack.append(item)
	if (stack.matches(':popover-open')) stack.hidePopover()
	stack.showPopover()
	if (!keep) setTimeout(() => item.remove(), 5000)
	return item
}
