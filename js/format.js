import {state, esc} from './core.js'

const COLORS = ['#f4e252', '#bccbfc', '#febcb4', '#ecd0ff', '#fec080', '#7ed8fc', '#c7d64b', '#ffb4f6']
const PICTURE = new RegExp(`^${location.origin.replace(/\./g, '\\.')}/api/picture/[a-zA-Z0-9]{24}\\.webp$`)

export function format(text) {
	const [first, ...rest] = text.split('\n')
	if (rest.length && isPicture(first)) return format(first) + format(rest.join('\n'))
	if (text.startsWith('blob:')) return picture(text)
	const codes = []
	const keep = html => `\0${codes.push(html) - 1}\0`
	return esc(text)
		.replace(/```[\w-]*\n?([\s\S]*?)```\n?/g, (match, code) => keep(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`))
		.replace(/`([^`\n]+)`/g, (match, code) => keep(`<code>${code}</code>`))
		.replace(/^ *(\|.*\|) *\n *\|[-:| ]*-[-:| ]*\| *(?:\n|$)((?: *\|.*\| *(?:\n|$))*)/gm, (match, head, rows) => `<table><tr>${cells(head, 'th')}</tr>${rows.split('\n').filter(row => row.trim()).map(row => `<tr>${cells(row.trim(), 'td')}</tr>`).join('')}</table>`)
		.replace(/(?:^ *[-*] .*(?:\n|$))+/gm, items => `<ul>${listItems(items, /^ *[-*] /)}</ul>`)
		.replace(/(?:^ *\d+[.)] .*(?:\n|$))+/gm, items => `<ol start="${parseInt(items)}">${listItems(items, /^ *\d+[.)] /)}</ol>`)
		.replace(/^#{1,6} (.+)(?:\n|$)/gm, '<strong class="heading">$1</strong>')
		.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<]+?(?=&quot;|[.,;:!?)]*(?:\s|<|\0|$))/g, (url, label, target) => link(target || url, label))
		.replace(/(^|\s|>)@([A-Za-z][\w.-]*\w)/g, (match, space, name) => {
			const person = state.people.find(person => person.name.toLowerCase() === name.toLowerCase())
			return person ? `${space}<a class="mention" href="/${person.name}">@${name}</a>` : match
		})
		.replace(/(^|\s|>)#([a-z0-9][a-z0-9-]*[a-z0-9])\b/g, (match, space, name) => state.rooms.some(room => room.kind === 'group' && room.name === name) ? `${space}<a class="mention" href="/${name}">#${name}</a>` : match)
		.replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>')
		.replace(/(^|[\s(>])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1<em>$2</em>')
		.replace(/\0(\d+)\0/g, (match, index) => codes[index])
}

function link(url, label) {
	if (url.startsWith(location.origin + '/') && /^\/[\w-]+(#[\d/]+)?$/.test(url.slice(location.origin.length))) return `<a href="${url.slice(location.origin.length)}">${label || url}</a>`
	return `<a href="${url}" target="_blank" rel="noopener">${label || (PICTURE.test(url) ? picture(url) : url)}</a>`
}

function listItems(items, marker) {
	return items.split('\n').filter(item => item.trim()).map(item => `<li>${item.replace(marker, '')}</li>`).join('')
}

function picture(url) {
	return `<img class="picture" src="${esc(url)}" alt="" data-click="enlarge" data-load="loaded">`
}

function cells(row, tag) {
	return row.slice(1, -1).split('|').map(cell => `<${tag}>${cell.trim()}</${tag}>`).join('')
}

export function isPicture(text) {
	return PICTURE.test(text) || /^blob:\S+$/.test(text)
}

export function caption(body) {
	const [first, ...rest] = body.split('\n')
	return isPicture(first) && rest.join('\n').trim()
}

export function summary(body) {
	return caption(body) ? 'Picture: ' + caption(body).slice(0, 120) : isPicture(body) ? 'Picture' : body.slice(0, 120)
}

export function quote(author, body) {
	return `<b>${esc(author)}</b> ${esc(summary(body))}`
}

export function clock(time) {
	return new Date(time * 1000).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})
}

export function daysAgo(time) {
	const date = new Date(time * 1000)
	const today = new Date()
	return Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(date.getFullYear(), date.getMonth(), date.getDate())) / 864e5)
}

export function when(time) {
	const days = daysAgo(time)
	const date = new Date(time * 1000)
	const label = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? date.toLocaleDateString('en-GB', {weekday: 'long'}) : date.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'})
	return `${label}, ${clock(time)}`
}

export function ago(time) {
	const days = daysAgo(time)
	const date = new Date(time * 1000)
	return days === 0 ? clock(time) : days === 1 ? 'Yesterday' : days < 7 ? date.toLocaleDateString('en-GB', {weekday: 'short'}) : date.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})
}

export function avatar(name, kind, size = '', attributes = '') {
	const version = name === state.me?.name ? state.me.avatar : state.people?.find(person => person.name === name)?.avatar
	return version ? `<img class="avatar ${kind} ${size}" src="/img/avatar/${encodeURIComponent(name)}.webp?${version}" alt="" ${attributes}>` : `<i class="avatar ${kind} ${size}" style="--color:${color(name)}">${esc(name[0])}</i>`
}

export function avatarOf(name, size = '', attributes = '') {
	return avatar(name || '?', state.people.find(person => person.name === name)?.kind || 'human', size, attributes)
}

export function roomIcon(room, size = '', attributes = '') {
	return room.kind === 'group' ? `<i class="avatar group ${size}">#</i>` : avatarOf(otherMember(room), size, attributes)
}

export function color(name) {
	return COLORS[(state.people?.find(person => person.name === name)?.id ?? 0) % COLORS.length]
}

export function title(room) {
	if (room.kind === 'group') return '#' + room.name
	const members = room.members.split(',')
	return members.includes(state.me.name) ? members.find(name => name !== state.me.name) : members.join(' ↔ ')
}

export function address(room) {
	return room.kind === 'dm' && room.members.split(',').includes(state.me.name) ? otherMember(room) : room.name
}

export function otherMember(room) {
	return room?.members.split(',').find(name => name !== state.me.name)
}

export function describe(name) {
	const person = state.people.find(person => person.name === name)
	return person?.kind === 'agent' ? `Agent of ${person.owner}` : 'Human'
}
