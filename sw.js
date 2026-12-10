addEventListener('push', event => {
	const {title, body, url} = event.data.json()
	event.waitUntil(Promise.all([clients.matchAll({type: 'window'}), registration.pushManager.getSubscription()]).then(([windows, subscription]) => windows.some(client => client.focused) && !subscription.endpoint.includes('.apple.com') || registration.showNotification(title, {body, data: url, icon: '/img/icon.png'})))
})

addEventListener('notificationclick', event => {
	event.notification.close()
	event.waitUntil(clients.matchAll({type: 'window'}).then(windows => windows[0] ? windows[0].focus().then(client => client.postMessage(event.notification.data)) : clients.openWindow(event.notification.data)))
})
