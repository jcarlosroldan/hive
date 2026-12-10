const PATHS = {
	plus: 'M12 5v14M5 12h14',
	search: 'M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0zM15.5 15.5 20 20',
	send: 'M6 5.2 20.6 12 6 18.8 8.4 12zM8.4 12h4.6',
	check: 'M5 12.5l4.5 4.5L19 7.5',
	bot: 'M9 7h6a5 5 0 0 1 5 5v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-3a5 5 0 0 1 5-5zM12 7V3.5M9.5 13.5h.01M14.5 13.5h.01',
	back: 'M15 5l-7 7 7 7',
	next: 'M9 5l7 7-7 7',
	down: 'M12 5v14M6 13l6 6 6-6',
	image: 'M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM7.2 10a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0zM4 18l5-5 3 3 3-3 5 5',
	close: 'M6 6l12 12M18 6 6 18',
	reply: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v5',
	edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
	smile: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0zM8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
	thread: 'M20 11.5a8 8 0 0 1-11.7 7.1L4 20l1.2-4A8 8 0 1 1 20 11.5zM8.5 10h7M8.5 13.5h4.5',
	link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
	trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'
}

export function icon(name) {
	return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[name]}"/></svg>`
}
