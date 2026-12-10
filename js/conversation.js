import {Component, state, watch, errors, api, busy, modal, toast, failure, go, esc, $} from './core.js'
import {icon} from './icons.js'
import {format, isPicture, caption, quote, clock, daysAgo, when, ago, avatar, avatarOf, roomIcon, hue, title, otherMember, describe} from './format.js'

const SKELETON = [[11, 16], [7], [13, 18, 9]].map(group => group.map((width, index) => `<div class="message ${index ? '' : 'first'} ${index === group.length - 1 ? 'last' : ''}"><i class="avatar small skeleton"></i><div class="bubble skeleton" style="width:${width}rem"></div></div>`).join('')).join('')
const cache = {}
const complete = new Set()
const panes = new Set()
const anchored = new ResizeObserver(entries => entries.forEach(({target}) => target.scrollTop = target.scrollHeight - target.clientHeight - target.fromBottom))
let pending = 0
let outbox = Promise.resolve()
let typing = 0
let emojis = null

addEventListener('click', closeMenu)
addEventListener('scroll', closeMenu, true)
addEventListener('resize', closeMenu)
document.addEventListener('keydown', event => {
	if (event.key === 'Escape') closeMenu()
	const textarea = $('#thread .composer textarea') || $('#chat .composer textarea')
	if (textarea && !$('#modal').open && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest('input, textarea, [contenteditable]')) textarea.focus()
})

class Pane extends Component {
	threaded = false
	room = null
	root = null
	painted = 0
	editing = null
	staged = []

	constructor(element) {
		super(element)
		panes.add(this)
		Object.assign(element.dataset, {paste: 'paste', dragover: 'dragover', drop: 'drop', contextmenu: 'menu'})
	}

	get key() {
		return this.threaded ? this.root && 'thread ' + this.root : this.room
	}

	get list() {
		return cache[this.key]
	}

	get box() {
		return this.$('.messages')
	}

	get textarea() {
		return this.$('.composer textarea')
	}

	composer(placeholder) {
		return `<div class="composer" data-click="focus" data-mousedown="hold">
			<label class="icon attach" title="Send a picture">${icon('image')}<input type="file" accept="image/*" multiple hidden data-change="choose"></label>
			<textarea rows="1" placeholder="${placeholder}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="send" data-input="typed" data-keydown="press"></textarea>
			<button class="send" title="Send" data-click="send">${icon('send')}</button>
		</div>`
	}

	paint(bottom) {
		const box = this.box
		const stick = bottom || !this.painted || box.scrollHeight - box.scrollTop - box.clientHeight < 40
		box.classList.remove('loading')
		box.innerHTML = this.list.length ? this.bubbles(this.list) : '<p class="divider">No messages yet</p>'
		if (stick) box.scrollTop = box.scrollHeight
		box.fromBottom = box.scrollHeight - box.scrollTop - box.clientHeight
		anchored.observe(box)
		this.painted = this.list.reduce((top, message) => Math.max(top, message.id), 0)
	}

	bubbles(list) {
		const marker = this.marker(list)
		return list.map((message, index) => {
			const previous = list[index - 1]
			const next = list[index + 1]
			return (!previous || apart(previous, message) ? `<p class="divider">${when(message.created)}</p>` : '')
				+ (message.id === marker ? this.divider(list) : '')
				+ this.bubble(message, !joins(previous, message) || message.id === marker || !this.threaded && previous.replies > 0, !joins(message, next) || next.id === marker || !this.threaded && message.replies > 0)
		}).join('')
	}

	bubble(message, first, end) {
		const me = state.me.name
		const mine = message.author === me
		const mentioned = !mine && new RegExp(`@${me.replace(/\./g, '\\.')}\\b`, 'i').test(message.body)
		const classes = [message.kind, mine && 'mine', first && 'first', end && 'last', mentioned && 'mentioned', isPicture(message.body) && 'photo', caption(message.body) && 'captioned', !mine && this.painted && message.id > this.painted && 'fresh', message.state].filter(Boolean).join(' ')
		const author = first ? `<a class="author" href="/${esc(message.author)}">${esc(message.author)}${message.kind === 'agent' ? `<small>agent of ${esc(message.owner)}</small>` : ''}</a>` : ''
		const actions = message.state === 'failed' ? '<nav class="actions"><button data-click="resend">Retry</button><button data-click="discard">Discard</button></nav>'
			: !message.state ? `<nav class="actions">${message.cost == null ? '' : `<span class="cost" title="Cost of this message">${message.cost < .01 ? '<$0.01' : '$' + (+message.cost).toFixed(2)}</span>`}<button class="icon" data-click="pick" title="React">${icon('smile')}</button>${this.threaded ? '' : `<button class="icon" data-click="openThread" title="Reply in thread">${icon('thread')}</button><button class="icon" data-click="quote" title="Quote">${icon('reply')}</button>`}<button class="icon" data-click="copyLink" title="Copy link">${icon('link')}</button>${mine ? `<button class="icon" data-click="edit" title="Edit">${icon('edit')}</button>` : ''}${mine || message.owner === me ? `<button class="icon" data-click="delete" title="Delete">${icon('trash')}</button>` : ''}</nav>` : ''
		const stamp = {sending: 'Sending…', failed: 'Not sent', saving: 'Saving…', deleting: 'Deleting…'}[message.state] || (message.edited ? 'edited ' : '') + clock(message.created) + (mine ? icon('check') : '')
		const reply = message.reply_author ? `<span class="quote" data-click="jump" data-to="${message.reply_to}">${quote(message.reply_author, message.reply_body)}</span>` : ''
		const replies = !this.threaded && message.replies ? `<button class="replies" data-click="openThread"><span class="repliers">${message.repliers.split(',').slice(0, 3).map(name => avatarOf(name, 'tiny')).join('')}</span><b>${message.replies} ${message.replies > 1 ? 'replies' : 'reply'}</b><small>Last reply ${daysAgo(message.replied) === 0 ? 'at ' + clock(message.replied) : daysAgo(message.replied) === 1 ? 'yesterday' : 'on ' + ago(message.replied)}</small>${icon('next')}</button>` : ''
		return `<div class="message ${classes}" data-id="${message.id}" style="--hue:${hue(message.author)}">${avatar(message.author, message.kind, 'small', 'data-click="enlarge"')}<div class="bubble" data-click="select">${author}${reply}${format(message.body)}<time>${stamp}</time></div>${reactions(message)}${replies}${actions}</div>`
	}

	scrolled(box) {
		if (box.clientHeight) box.fromBottom = box.scrollHeight - box.scrollTop - box.clientHeight
	}

	loaded(image) {
		const box = image.closest('.messages')
		if (box && box.scrollHeight - box.scrollTop - box.clientHeight < image.offsetHeight + 150) box.scrollTop = 1e9
	}

	flash(id) {
		const bubble = this.$(`.message[data-id="${id}"] .bubble`)
		if (!bubble) return toast('That message could not be found')
		bubble.scrollIntoView({block: 'center', behavior: 'smooth'})
		bubble.animate([{filter: 'brightness(1.8)'}, {filter: 'none'}], 1500)
	}

	jump(quote) {
		this.flash(Number(quote.dataset.to))
	}

	select(bubble, event) {
		if (!event.target.closest('a') && bubble.parentElement.querySelector('.actions')) bubble.parentElement.classList.toggle('picked')
	}

	enlarge(image, event) {
		event.preventDefault()
		modal(`<img class="enlarged" src="${esc(image.src)}" alt="" data-click="dismiss">`, this, 'viewer')
	}

	menu(pane, event) {
		const message = event.target.closest('.message:has(.actions button)')
		if (!message || event.target.closest('a, .picture') || !getSelection().isCollapsed) return
		event.preventDefault()
		closeMenu()
		const menu = document.createElement('div')
		menu.className = 'context'
		menu.dataset.id = message.dataset.id
		for (const button of message.querySelectorAll('.actions button')) {
			const item = button.cloneNode(true)
			item.className = ''
			item.append(item.title)
			item.removeAttribute('title')
			menu.append(item)
		}
		menu.style.setProperty('--fill', getComputedStyle(message).getPropertyValue('--fill'))
		menu.style.color = getComputedStyle(message.querySelector('.bubble')).color
		this.element.append(menu)
		menu.style.left = Math.min(event.clientX, innerWidth - menu.offsetWidth - 8) + 'px'
		menu.style.top = Math.min(event.clientY, innerHeight - menu.offsetHeight - 8) + 'px'
	}

	async pick(button) {
		const id = button.closest('[data-id]').dataset.id
		emojis ||= await fetch('/img/emoji.json').then(response => response.json())
		modal(`<input class="search" placeholder="Search emoji" autocomplete="off" autofocus data-input="filter" data-keydown="first"><div class="emojis" data-id="${id}"></div>`, this, 'picker')
		this.filter()
	}

	filter() {
		const words = $('#modal .search').value.toLowerCase().split(/\s+/).filter(Boolean)
		const recent = words.length ? [] : JSON.parse(localStorage.recent || '[]')
		const names = [...recent, ...emojis.filter(([name, title]) => !recent.includes(name) && words.every(word => title.includes(word))).map(([name]) => name)]
		$('#modal .emojis').innerHTML = names.map(name => `<button data-click="react" data-emoji="${name}" title=":${name}:"><img src="/img/emoji/${name}.webp" alt=":${name}:" loading="lazy"></button>`).join('') || '<p>No emoji found</p>'
	}

	first(input, event) {
		if (event.key !== 'Enter') return
		event.preventDefault()
		$('#modal [data-emoji]')?.click()
	}

	async react(button) {
		const id = Number(button.closest('[data-id]').dataset.id)
		const emoji = button.dataset.emoji
		if (button.closest('#modal')) {
			this.dismiss()
			localStorage.recent = JSON.stringify([emoji, ...JSON.parse(localStorage.recent || '[]').filter(known => known !== emoji)].slice(0, 24))
		}
		try {
			replaceMessage(await api('react', {id, emoji}))
		} catch (error) {
			toast(error.message)
		}
		repaint()
	}

	copyLink(button) {
		const message = messageOf(button)
		navigator.clipboard.writeText(`${location.origin}/${message.room}#${message.thread ? message.thread + '/' : ''}${message.id}`).then(() => toast('Link copied'))
	}

	edit(button) {
		this.unquote?.()
		this.stopEditing()
		this.editing = messageOf(button).id
		this.textarea.value = find(this.editing).body
		this.$('.composer').classList.add('editing')
		this.textarea.focus()
	}

	stopEditing() {
		if (!this.editing) return
		this.editing = null
		this.textarea.value = ''
		this.$('.composer').classList.remove('editing')
	}

	async save(body) {
		const message = find(this.editing)
		const previous = message.body
		this.stopEditing()
		Object.assign(message, {body, state: 'saving'})
		repaint()
		try {
			Object.assign(message, await api('edit', {id: message.id, body}), {state: null})
			replaceMessage(message)
		} catch (error) {
			Object.assign(message, {body: previous, state: null})
			toast(error.message)
		}
		repaint()
	}

	async delete(button) {
		const message = messageOf(button)
		if (!confirm('Delete this message for everyone?')) return
		message.state = 'deleting'
		repaint()
		try {
			await api('delete', {id: message.id})
			dropMessage(message)
			const thread = this.threaded ? this : this.thread
			if (thread.root === message.id) thread.close()
		} catch (error) {
			message.state = null
			toast(error.message)
		}
		repaint()
	}

	resend(button) {
		queue(messageOf(button))
		repaint()
	}

	discard(button) {
		dropMessage(messageOf(button))
		repaint()
	}

	focus(composer, event) {
		if (event.target === composer) this.textarea.focus()
	}

	hold(composer, event) {
		if (event.target.closest('button, .suggestions')) event.preventDefault()
	}

	typed(textarea) {
		this.suggest(textarea)
		if (!this.room || this.editing || !textarea.value.trim() || Date.now() - typing < 1000) return
		typing = Date.now()
		api('action', {room: this.room, text: 'typing', seconds: 3}).catch(() => {})
	}

	suggest(textarea) {
		const [, sign, typed] = textarea.value.slice(0, textarea.selectionStart).match(/(?:^|\s)([@#])([\w.-]*)$/)?.map(part => part.toLowerCase()) || []
		const items = sign === '@' ? state.people.filter(person => person.name !== state.me.name && person.name.toLowerCase().startsWith(typed)).map(person => `<li class="person" data-click="mention" data-mention="@${esc(person.name)}">${avatar(person.name, person.kind, 'small')}${esc(person.name)}<small>${esc(describe(person.name))}</small></li>`)
			: sign === '#' ? state.rooms.filter(room => room.kind === 'group' && room.name.startsWith(typed)).map(room => `<li class="person" data-click="mention" data-mention="#${room.name}"><i class="avatar group small">#</i>${room.name}<small>${esc(room.topic || '')}</small></li>`) : []
		this.$('.suggestions')?.remove()
		if (items.length) this.$('.composer').insertAdjacentHTML('afterbegin', `<ul class="suggestions">${items.slice(0, 6).join('').replace('class="person"', 'class="person chosen"')}</ul>`)
	}

	mention(item) {
		const textarea = this.textarea
		const before = textarea.value.slice(0, textarea.selectionStart).replace(/[@#][\w.-]*$/, `${item.dataset.mention} `)
		textarea.value = before + textarea.value.slice(textarea.selectionStart)
		textarea.setSelectionRange(before.length, before.length)
		textarea.focus()
		this.$('.suggestions').remove()
	}

	press(textarea, event) {
		const suggestions = this.$('.suggestions')
		if (suggestions && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key) && !event.shiftKey && !event.isComposing) {
			event.preventDefault()
			const items = [...suggestions.children]
			const chosen = items.findIndex(item => item.classList.contains('chosen'))
			if (event.key === 'Escape') return suggestions.remove()
			if (event.key === 'Enter' || event.key === 'Tab') return this.mention(items[chosen])
			items[chosen].classList.remove('chosen')
			return items.at((chosen + (event.key === 'ArrowDown' ? 1 : -1)) % items.length).classList.add('chosen')
		}
		if (event.key === 'Escape') return this.escape()
		if (event.key !== 'Enter' || event.shiftKey || event.isComposing || matchMedia('(pointer: coarse)').matches) return
		event.preventDefault()
		this.send()
	}

	choose(input) {
		this.stage([...input.files])
		input.value = ''
	}

	paste(pane, event) {
		if (!event.clipboardData.files.length) return
		event.preventDefault()
		this.stage([...event.clipboardData.files])
	}

	dragover(pane, event) {
		if (event.dataTransfer.types.includes('Files')) event.preventDefault()
	}

	drop(pane, event) {
		if (!event.dataTransfer.types.includes('Files')) return
		event.preventDefault()
		this.stage([...event.dataTransfer.files])
	}

	stage(files) {
		const pictures = files.filter(file => file.type.startsWith('image/'))
		if (!pictures.length || !this.textarea || !this.list || this.editing) return
		this.staged.push(...pictures.map(file => ({file, url: URL.createObjectURL(file)})))
		this.showStaged()
		this.textarea.focus()
	}

	unstage(button) {
		URL.revokeObjectURL(this.staged.splice(Number(button.dataset.index), 1)[0].url)
		this.showStaged()
	}

	clearStaged() {
		this.staged.forEach(({url}) => URL.revokeObjectURL(url))
		this.staged = []
	}

	showStaged() {
		this.$('.staged')?.remove()
		if (this.staged.length) this.$('.composer').insertAdjacentHTML('afterbegin', `<div class="staged">${this.staged.map(({url}, index) => `<span><img src="${url}" alt=""><button class="icon" data-click="unstage" data-index="${index}" title="Remove">${icon('close')}</button></span>`).join('')}</div>`)
		this.textarea.placeholder = this.staged.length ? 'Add a caption' : this.threaded ? 'Reply' : 'Message'
	}

	send() {
		const textarea = this.textarea
		const body = textarea.value.trim()
		textarea.focus()
		this.$('.suggestions')?.remove()
		if (this.editing) return body && this.save(body)
		if (!this.list || !body && !this.staged.length) return
		const pictures = this.staged
		this.staged = []
		this.showStaged()
		textarea.value = ''
		typing = 0
		if (pictures.length) this.upload(pictures, body, this.room, this.root)
		else this.compose({body}, this.room, this.root)
	}

	async upload(pictures, text, room, root) {
		for (const [index, {file, url}] of pictures.entries()) {
			const bitmap = await createImageBitmap(file).catch(() => null)
			if (!bitmap) {
				toast(errors.invalidImage())
				continue
			}
			const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
			const canvas = Object.assign(document.createElement('canvas'), {width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale)})
			canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
			this.compose({body: url + (index === pictures.length - 1 && text ? '\n' + text : ''), image: canvas.toDataURL('image/jpeg', .85)}, room, root)
		}
	}

	compose(content, room, root) {
		const here = room === this.room && root === this.root
		const quoted = here && this.replying
		const local = {id: --pending, room, thread: root, author: state.me.name, kind: state.me.kind, reply_to: quoted?.id, reply_author: quoted?.author, reply_body: quoted?.body, nonce: crypto.randomUUID().replaceAll('-', ''), created: Math.floor(Date.now() / 1000), state: 'sending', ...content}
		cache[root ? 'thread ' + root : room].push(local)
		if (quoted) this.unquote()
		if (here) {
			this.firstNew = null
			this.paint(true)
		}
		queue(local)
	}
}

export class Chat extends Pane {
	path = null
	draft = null
	replying = null
	firstNew = null
	loadingOlder = false
	last = 0
	since = 0
	failures = 0
	offline = null

	constructor(element, thread) {
		super(element)
		this.thread = thread
		thread.chat = this
		watch(['path', 'hash'], () => state.path === this.path ? this.goTo(state.hash) : this.open())
	}

	async open() {
		const path = this.path = state.path
		this.thread.close()
		this.clearStaged()
		this.room = this.draft = this.editing = this.replying = this.firstNew = null
		this.painted = 0
		document.body.classList.toggle('open', Boolean(path))
		if (!path) return this.element.innerHTML = '<p class="empty">Pick a chat or <button data-click="agents">add your agent</button></p>'
		const person = path !== state.me.name && state.people.some(person => person.name === path)
		const info = state.rooms.find(room => person ? room.kind === 'dm' && room.members.split(',').sort().join() === [state.me.name, path].sort().join() : room.name === path)
		if (person && !info) {
			this.draft = path
			this.render(path, describe(path), avatarOf(path, '', 'data-click="enlarge"'), false)
			this.box.classList.remove('loading')
			return this.box.innerHTML = `<p class="divider">Say hi to ${esc(path)}</p>`
		}
		const name = this.room = info?.name || path
		if (info?.unread) state.rooms = state.rooms.map(room => room === info ? {...room, unread: 0} : room)
		this.show(info, info?.kind || 'group', info?.topic)
		const data = await api('room', {room: name}).catch(error => ({error}))
		if (this.room !== name) return
		if (data.error?.code) {
			toast(data.error.message)
			return go('/', true)
		}
		if (data.error) return this.box.innerHTML = failure('This chat could not load')
		if (!info) this.show(info, data.kind, data.topic)
		cache[name] = [...data.messages, ...(cache[name] || []).filter(message => message.id < 0)]
		complete.delete(name)
		this.firstNew = info?.unread ? data.messages.filter(message => message.author !== state.me.name).at(-info.unread)?.id : null
		this.paint()
		await this.goTo(state.hash)
		this.older()
	}

	retry() {
		this.open()
	}

	agents() {
		$('#personal').component.agents()
	}

	show(info, kind, topic) {
		const dm = kind === 'dm'
		this.render(info ? title(info) : this.room, dm ? dmSubtitle(info) : topic, info ? roomIcon(info, '', 'data-click="enlarge"') : '<i class="avatar group">#</i>', dm && !info?.members.split(',').includes(state.me.name))
		if (this.list) this.paint()
	}

	render(heading, subtitle, picture, readonly) {
		this.element.innerHTML = `<header><a class="icon back" href="/" title="Back">${icon('back')}</a>${picture}<h1>${esc(heading)}</h1><p data-subtitle="${esc(subtitle || '')}">${esc(subtitle || '')}</p>${limits(heading)}</header>
			<div class="messages loading" data-scroll="scrolled">${SKELETON}</div>
			<button class="icon bottom" title="Latest messages" data-click="bottom">${icon('down')}</button>
			${readonly ? '<p class="readonly">Only they can write here</p>' : this.composer('Message')}`
		this.textarea?.focus()
	}

	paint(bottom) {
		super.paint(bottom)
		this.placeArrow()
	}

	marker() {
		return this.firstNew
	}

	divider() {
		return '<p class="divider new">New messages</p>'
	}

	scrolled(box) {
		super.scrolled(box)
		this.placeArrow()
		this.older()
	}

	placeArrow() {
		const box = this.box
		this.$('.bottom')?.classList.toggle('shown', box.scrollHeight - box.scrollTop - box.clientHeight > box.clientHeight / 2)
	}

	bottom() {
		this.box.scrollTo({top: 1e9, behavior: 'smooth'})
	}

	async older(force) {
		const name = this.room
		const box = this.box
		const oldest = this.list?.find(message => message.id > 0)
		if (this.loadingOlder || complete.has(name) || !oldest || box.classList.contains('loading') || !force && box.scrollTop > 200) return false
		this.loadingOlder = true
		const data = await api('room', {room: name, before: oldest.id}).catch(() => null)
		this.loadingOlder = false
		if (this.room !== name || !data) return false
		if (!data.messages.length) return complete.add(name) && false
		const fromBottom = box.fromBottom
		cache[name] = [...data.messages, ...cache[name]]
		this.paint()
		box.scrollTop = box.scrollHeight - box.clientHeight - fromBottom
		box.fromBottom = fromBottom
		if (!force) this.older()
		return true
	}

	async goTo(hash) {
		if (!/^\d+(\/\d+)?$/.test(hash)) return
		const [root, id] = hash.split('/').map(Number)
		if (id) {
			if (this.thread.root !== root) await this.thread.open(root)
			return this.thread.flash(id)
		}
		this.flash(root)
	}

	async flash(id) {
		while (!this.$(`.message[data-id="${id}"]`) && await this.older(true));
		super.flash(id)
	}

	openThread(button) {
		this.thread.open(Number(button.closest('[data-id]').dataset.id))
	}

	quote(button) {
		this.stopEditing()
		this.unquote()
		this.replying = messageOf(button)
		this.$('.composer').insertAdjacentHTML('afterbegin', `<div class="replying"><span class="quote">${quote(this.replying.author, this.replying.body)}</span><button class="icon" data-click="unquote" title="Cancel quote">${icon('close')}</button></div>`)
		this.textarea.focus()
	}

	unquote() {
		this.replying = null
		this.$('.replying')?.remove()
	}

	escape() {
		this.editing ? this.stopEditing() : this.unquote()
	}

	send() {
		if (!this.draft) return super.send()
		const body = this.textarea.value.trim()
		if (body) busy(this.$('.send'), async () => {
			await api('send', {to: this.draft, body})
			state.rooms = await api('rooms')
			this.open()
		}, this.$('.composer'))
	}

	poll() {
		this.sync().finally(() => setTimeout(() => this.poll(), 3000))
	}

	async sync() {
		this.last ||= state.me.last
		const data = await api('sync', {after: this.last, room: this.room || '', since: this.since}).catch(() => null)
		this.failures = data ? 0 : this.failures + 1
		if (this.failures > 1) this.offline ||= toast('Reconnecting…', true)
		else {
			this.offline?.remove()
			this.offline = null
		}
		if (!data) return
		this.since = data.now
		state.rooms = data.rooms
		let fresh = false
		for (const message of data.edited) {
			const known = keys(message).map(key => cache[key]?.find(known => known.id === message.id)).find(Boolean)
			if (!known || known.edited === message.edited && known.reactions === message.reactions && known.replies === message.replies) continue
			replaceMessage(message)
			fresh ||= message.room === this.room
		}
		for (const message of data.messages) {
			this.last = Math.max(this.last, message.id)
			const list = cache[message.thread ? 'thread ' + message.thread : message.room]
			if (!list || list.some(known => known.id === message.id)) continue
			const twin = message.author === state.me.name && list.find(known => known.id < 0 && known.body === message.body)
			twin ? list.splice(list.indexOf(twin), 1, message) : list.push(message)
			fresh ||= message.room === this.room
		}
		this.showActions(data.actions)
		if (fresh) repaint()
	}

	showActions(actions) {
		const subtitle = this.$('header p')
		if (!subtitle) return
		const groups = Object.entries(actions.reduce((groups, action) => ((groups[action.text] ||= []).push('@' + action.name), groups), {}))
		subtitle.textContent = groups.map(([text, names]) => `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} ${text}`).join(', ') || subtitle.dataset.subtitle
		subtitle.classList.toggle('acting', groups.length > 0)
	}
}

export class Thread extends Pane {
	threaded = true

	constructor(element) {
		super(element)
		if (localStorage.threadWidth) $('main').style.setProperty('--thread', localStorage.threadWidth)
	}

	async open(id) {
		this.stopEditing()
		this.clearStaged()
		this.room = this.chat.room
		this.root = id
		this.painted = 0
		$('main').classList.add('threaded')
		this.element.innerHTML = `<div class="resizer" title="Drag to resize" data-pointerdown="resize"></div><header><h2>Thread</h2><p>${esc(this.chat.$('header h1').textContent)}</p><button class="icon" data-click="close" title="Close thread">${icon('close')}</button></header>
			<div class="messages" data-scroll="scrolled"></div>
			${this.chat.$('.readonly') ? '<p class="readonly">Only they can write here</p>' : this.composer('Reply')}`
		cache[this.key] ||= [find(id)].filter(Boolean)
		this.paint()
		this.textarea?.focus()
		const list = await api('thread', {id}).catch(error => ({error}))
		if (this.root !== id) return
		if (list.error?.code) {
			toast(list.error.message)
			return this.close()
		}
		if (list.error) return this.box.innerHTML = failure('This thread could not load')
		cache[this.key] = [...list, ...cache[this.key].filter(message => message.id < 0)]
		this.paint()
	}

	retry() {
		this.open(this.root)
	}

	close() {
		this.editing = null
		this.clearStaged()
		this.root = null
		$('main').classList.remove('threaded')
		this.element.innerHTML = ''
	}

	escape() {
		this.editing ? this.stopEditing() : this.close()
	}

	marker(list) {
		return list[1]?.id
	}

	divider(list) {
		return `<p class="divider">${list.length - 1} ${list.length > 2 ? 'replies' : 'reply'}</p>`
	}

	resize(handle, event) {
		const main = $('main')
		const move = event => main.style.setProperty('--thread', Math.round(Math.min(Math.max(innerWidth - event.clientX, 288), innerWidth * .6)) + 'px')
		handle.setPointerCapture(event.pointerId)
		handle.addEventListener('pointermove', move)
		handle.addEventListener('lostpointercapture', () => {
			handle.removeEventListener('pointermove', move)
			localStorage.threadWidth = main.style.getPropertyValue('--thread')
		}, {once: true})
	}
}

function repaint() {
	for (const pane of panes) if (pane.list) pane.paint()
}

function find(id) {
	for (const pane of panes) {
		const message = pane.list?.find(message => message.id === id)
		if (message) return message
	}
}

function messageOf(element) {
	return find(Number(element.closest('[data-id]').dataset.id))
}

function keys(message) {
	return [message.room, 'thread ' + (message.thread || message.id)]
}

function replaceMessage(message) {
	for (const key of keys(message)) cache[key] &&= cache[key].map(known => known.id === message.id ? message : known)
}

function dropMessage(message) {
	for (const key of keys(message)) cache[key] &&= cache[key].filter(known => known.id !== message.id)
}

function queue(local) {
	local.state = 'sending'
	outbox = outbox.then(() => deliver(local))
}

async function deliver(local) {
	const key = local.thread ? 'thread ' + local.thread : local.room
	try {
		if (local.image) {
			const {url} = await api('upload', {image: local.image})
			const [blob, ...rest] = local.body.split('\n')
			URL.revokeObjectURL(blob)
			Object.assign(local, {body: [url, ...rest].join('\n'), image: null})
		}
		const message = await api('send', {room: local.room, body: local.body, reply: local.reply_to, thread: local.thread, nonce: local.nonce})
		cache[key] = cache[key].some(known => known.id === message.id) ? cache[key].filter(known => known !== local) : cache[key].map(known => known === local ? message : known)
	} catch (error) {
		if (!error.code) local.state = 'failed'
		else {
			dropMessage(local)
			toast(error.message)
			const textarea = [...panes].find(pane => pane.key === key)?.textarea
			if (textarea && !textarea.value && !local.body.startsWith('blob:')) textarea.value = local.body
		}
	}
	repaint()
}

function closeMenu() {
	$('.context')?.remove()
}

function apart(earlier, later) {
	return later.created - earlier.created > 7200 || new Date(earlier.created * 1000).toDateString() !== new Date(later.created * 1000).toDateString()
}

function joins(earlier, later) {
	return Boolean(earlier && later) && earlier.author === later.author && later.created - earlier.created < 600 && !apart(earlier, later)
}

function reactions(message) {
	const groups = (message.reactions?.split(',') || []).reduce((groups, pair) => {
		const [emoji, name] = pair.split(':')
		;(groups[emoji] ||= []).push(name)
		return groups
	}, {})
	const chips = Object.entries(groups).map(([emoji, names]) => `<button class="${names.includes(state.me.name) ? 'mine' : ''}" data-click="react" data-emoji="${emoji}"><img src="/img/emoji/${emoji}.webp" alt=":${emoji}:">${names.length > 1 ? names.length : ''}<span class="who"><img src="/img/emoji/${emoji}.webp" alt="">${who(names)} reacted with :${emoji}:</span></button>`)
	return chips.length ? `<div class="reactions">${chips.join('')}</div>` : ''
}

function who(names) {
	const shown = names.toSorted((one, other) => (other === state.me.name) - (one === state.me.name)).map(name => name === state.me.name ? 'You' : esc(name))
	return shown.length > 1 ? shown.slice(0, -1).join(', ') + ' and ' + shown.at(-1) : shown[0]
}

function dmSubtitle(room) {
	return room?.members.split(',').includes(state.me.name) ? describe(otherMember(room)) : 'Your agent\'s direct messages'
}

function limits(name) {
	const person = state.people.find(person => person.name === name)
	const fields = [['5 hours', person?.used_5h], ['Week', person?.used_week]].filter(([, used]) => used != null)
	return fields.length ? `<dl class="limits">${fields.map(([label, used]) => `<div><dt>${label}</dt><dd>${used}%</dd></div>`).join('')}</dl>` : ''
}
