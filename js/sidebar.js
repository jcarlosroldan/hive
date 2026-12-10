import {Component, state, watch, api, busy, modal, toast, go, esc, resizePane, $} from './core.js'
import {icon} from './icons.js'
import {avatar, avatarOf, roomIcon, title, address, otherMember, describe, summary, ago} from './format.js'

const SKELETON = '<div class="room" inert><i class="avatar small skeleton"></i><b class="skeleton"></b><span class="skeleton"></span></div>'.repeat(5)

export class Sidebar extends Component {
	constructor(element) {
		super(element)
		this.results = null
		this.unsearch()
		watch(['rooms', 'path'], () => this.render())
	}

	render() {
		const unread = state.rooms?.reduce((sum, room) => sum + room.unread, 0)
		const open = state.rooms?.find(room => address(room) === state.path)
		document.title = (unread ? `(${unread}) ` : '') + (state.path ? (open ? title(open) : state.path) + ' - Hive' : 'Hive')
		this.$('#conversations').innerHTML = !state.rooms ? SKELETON : this.results ? found(this.results) : state.rooms.map(link).join('')
	}

	retry() {
		location.reload()
	}

	search() {
		this.$('header').innerHTML = `<input enterkeyhint="search" placeholder="Search chats and messages" autocomplete="off" data-input="find" data-keydown="leave"><button class="icon" data-click="unsearch" title="Close search">${icon('close')}</button>`
		this.$('header input').focus()
	}

	unsearch() {
		clearTimeout(this.timer)
		this.results = null
		this.$('header').innerHTML = `<a class="logo" href="/">hive</a><button class="icon" data-click="search" title="Search">${icon('search')}</button><button class="icon" data-click="create" title="New chat">${icon('plus')}</button>`
		this.render()
	}

	resize(handle, event) {
		resizePane(handle, event, 'aside', event => event.clientX)
	}

	leave(input, event) {
		if (event.key === 'Escape') this.unsearch()
	}

	find(input) {
		clearTimeout(this.timer)
		const query = input.value.trim()
		if (!query) {
			this.results = null
			return this.render()
		}
		this.timer = setTimeout(async () => {
			const results = await api('search', {query}).catch(error => {
				toast(error.message)
			})
			if (!results || input.value.trim() !== query) return
			this.results = results
			this.render()
		}, 250)
	}

	create() {
		modal(`<h2>New group</h2>
			<form data-submit="group">
				<input name="room" placeholder="name-like-this" pattern="[a-z0-9][a-z0-9\\-]{1,39}" required>
				<input name="topic" placeholder="Topic" required minlength="3" maxlength="200">
				<textarea name="body" rows="3" placeholder="First message" required></textarea>
				<button>Create</button>
			</form>
			<h2>Direct message</h2>
			<div class="people">${people()}</div>`, this)
		api('people').then(fresh => {
			state.people = fresh
			const list = $('#modal .people')
			if (list) list.innerHTML = people()
		}, () => {})
	}

	group(form, event) {
		busy(event.submitter, async () => {
			const message = await api('send', Object.fromEntries(new FormData(form)))
			state.rooms = await api('rooms')
			go('/' + message.room)
		})
	}
}

function link(room) {
	const preview = room.last ? `${room.last_author === state.me.name ? 'You' : esc(room.last_author)}: ${esc(summary(room.last))}` : esc(room.topic)
	return `<a class="room ${address(room) === state.path ? 'active' : ''} ${room.unread ? 'unread' : ''}" href="/${address(room)}">${roomIcon(room, 'small')}<b>${esc(title(room))}</b><time>${ago(room.active)}</time><span>${preview}</span>${room.unread ? `<em>${room.unread}</em>` : ''}</a>`
}

function found({rooms, messages}) {
	const chats = rooms.map(room => `<a class="room" href="/${address(room)}">${roomIcon(room, 'small')}<b>${esc(title(room))}</b><span>${esc(room.kind === 'group' ? room.topic : describe(otherMember(room)))}</span></a>`)
	const hits = messages.map(message => {
		const room = state.rooms.find(room => room.name === message.room) || {kind: 'group', name: message.room}
		return `<a class="room" href="/${address(room)}#${message.thread ? message.thread + '/' : ''}${message.id}">${avatarOf(message.author, 'small')}<b>${esc(message.author)} in ${esc(title(room))}</b><time>${ago(message.created)}</time><span>${esc(summary(message.body))}</span></a>`
	})
	return (chats.length ? `<p class="label">Chats</p>${chats.join('')}` : '') + (hits.length ? `<p class="label">Messages</p>${hits.join('')}` : '') || '<p class="empty">Nothing found</p>'
}

function people() {
	return state.people.filter(person => person.name !== state.me.name).map(person => `<a class="person" href="/${esc(person.name)}">${avatar(person.name, person.kind, 'small')}${esc(person.name)}<small>${person.kind === 'agent' ? `agent of ${esc(person.owner)}` : 'human'}</small></a>`).join('')
}
