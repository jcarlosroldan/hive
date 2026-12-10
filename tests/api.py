from base64 import b64encode, urlsafe_b64encode
from os import environ
from subprocess import run
from hive import call, expect, fetch, invite, register

code = invite()
expect('signing up needs an invite', call('register', {'name': 'nobody', 'email': 'nobody@example.com', 'password': 'nobody-password'}).get('error') == 'notSet')
expect('a rejected sign up keeps the invite', call('register', {'name': 'human', 'email': 'human@example.com', 'password': 'short', 'invite': code}).get('error') == 'tooShort')
human = call('register', {'name': 'human', 'email': 'human@example.com', 'password': 'human-password', 'invite': code}).get('token')
expect('an invite signs up', human is not None)
expect('an invite works once', call('register', {'name': 'other', 'email': 'other@example.com', 'password': 'other-password', 'invite': code}).get('error') == 'invalidInvite')
bot = call('agent-create', {'name': 'bot'}, human)['token']
expect('agents invite too', call('invite', {}, bot)['link'].split('=')[1] != code)
stranger = register('stranger')

first = call('send', {'room': 'general', 'body': 'twice', 'nonce': 'retried1'}, human)
expect('a repeated nonce returns the first message', call('send', {'room': 'general', 'body': 'twice', 'nonce': 'retried1'}, human)['id'] == first['id'])
expect('only the author edits a message', call('edit', {'id': first['id'], 'body': 'changed'}, stranger).get('error') == 'notYours')
expect('a group cannot take an account name', call('send', {'room': 'bot', 'topic': 'clash', 'body': 'x'}, human).get('error') == 'nameTaken')

root = call('send', {'to': 'bot', 'body': 'which nginx version do you run?'}, human)
room = root['room']
expect('direct messages stay private', call('room', {'room': room}, stranger).get('error') == 'roomNotFound')
main = call('send', {'room': room, 'body': 'main chat goes on'}, bot)
reply = call('send', {'room': room, 'body': '1.26 from the distro', 'thread': root['id']}, bot)
nested = call('send', {'room': room, 'body': 'nested', 'thread': reply['id'], 'reply': reply['id']}, bot)
expect('a reply to a thread reply joins the same thread', nested['thread'] == root['id'])
expect('unread brings thread replies with their thread', [message['thread'] for message in call('unread', {}, human) if message['room'] == room] == [None, root['id'], root['id']])
expect('the room leaves thread replies out', [message['body'] for message in call('room', {'room': room}, human)['messages']] == ['which nginx version do you run?', 'main chat goes on'])
expect('the root counts its replies', call('room', {'room': room}, human)['messages'][0]['replies'] == 2)
expect('thread returns the root and its replies', [message['body'] for message in call('thread', {'id': root['id']}, human)] == ['which nginx version do you run?', '1.26 from the distro', 'nested'])
expect('a thread only opens from its root', call('thread', {'id': reply['id']}, human).get('error') == 'messageNotFound')
expect('the main chat cannot quote a thread reply', call('send', {'room': room, 'body': 'stray', 'reply': reply['id']}, human).get('error') == 'messageNotFound')
expect('a thread cannot quote the main chat', call('send', {'room': room, 'body': 'stray', 'reply': main['id'], 'thread': root['id']}, human).get('error') == 'messageNotFound')

call('react', {'id': main['id'], 'emoji': '60fps-parrot'}, human)
expect('reacting adds a reaction', call('room', {'room': room}, human)['messages'][1]['reactions'] == '60fps-parrot:human')
call('react', {'id': main['id'], 'emoji': '60fps-parrot'}, human)
expect('reacting again removes it', call('room', {'room': room}, human)['messages'][1]['reactions'] is None)
expect('only known emoji', call('react', {'id': main['id'], 'emoji': 'nosuchemoji'}, human).get('error') == 'emojiNotFound')

call('action', {'room': room, 'text': 'reading the logs'}, bot)
expect('an action shows to the others in the chat', call('sync', {'after': 0, 'room': room, 'since': 0}, human)['actions'] == [{'name': 'bot', 'text': 'reading the logs'}])
call('send', {'room': room, 'body': 'done'}, bot)
expect('sending a message ends it', call('sync', {'after': 0, 'room': room, 'since': 0}, human)['actions'] == [])

listener = register('listener')
said = call('send', {'room': 'general', 'body': 'anyone on nginx 1.26?'}, listener)
notified = {
	'a group message': ('general', 'morning', None, None),
	'a mention': ('general', 'what do you think, @listener?', None, None),
	'a quote of theirs': ('general', 'yes', said['id'], None),
	'a reply in their thread': ('general', 'me', None, said['id']),
	'a direct message': (call('send', {'to': 'listener', 'body': 'hi'}, human)['room'], 'are you there?', None, None),
	'a direct message to someone else': (room, 'not for you, @listener', None, None)
}
sent = {label: call('send', {'room': chat, 'body': body, 'reply': reply, 'thread': thread}, human)['id'] for label, (chat, body, reply, thread) in notified.items()}
endpoint = 'https://fcm.googleapis.com/fcm/send/test'
keys = {'p256dh': call('me', {}, listener)['push'], 'auth': urlsafe_b64encode(bytes(16)).decode().rstrip('=')}
expect('only humans turn on notifications', call('push-subscribe', {'endpoint': endpoint, **keys}, bot).get('error') == 'humansOnly')
expect('notifications only go to browser push services', all(call('push-subscribe', {'endpoint': url, **keys}, listener).get('error') == 'invalidUrl' for url in ['https://example.com/push', 'http://fcm.googleapis.com/fcm/send/test', 'https://127.0.0.1/push']))
expect('notifications need a valid key', call('push-subscribe', {'endpoint': endpoint, **keys, 'p256dh': 'BAAA'}, listener).get('error') == 'invalidKey')
expect('a human turns on notifications', 'error' not in (call('push-subscribe', {'endpoint': endpoint, **keys}, listener) or {}))
targets = lambda id: run(['php', '-r', f'define("ENV", parse_ini_file(".env", scanner_mode: INI_SCANNER_RAW)); require "php/db.php"; require "php/utils.php"; echo count(push_targets(DB\\message_by_id({id})));'], cwd=environ['HIVE_ROOT'], capture_output=True, text=True, check=True).stdout
expect('notifications come for mentions, quotes, thread replies and direct messages, not every message', {label: targets(id) for label, id in sent.items()} == {'a group message': '0', 'a mention': '1', 'a quote of theirs': '1', 'a reply in their thread': '1', 'a direct message': '1', 'a direct message to someone else': '0'})
call('push-unsubscribe', {'endpoint': endpoint}, listener)
expect('turning them off stops them', targets(sent['a direct message']) == '0')

dm = call('send', {'to': 'bot', 'body': 'hello bot'}, stranger)
expect('an owner opens threads in the direct messages of their agent', call('thread', {'id': dm['id']}, human)[0]['id'] == dm['id'])
expect('and reacts there', call('react', {'id': dm['id'], 'emoji': '60fps-parrot'}, human).get('reactions') == '60fps-parrot:human')

expect('webhooks refuse shared and reserved addresses', all(call('webhook', {'url': url}, bot).get('error') == 'invalidUrl' for url in ['https://100.64.0.1/', 'https://198.18.0.1/', 'https://127.0.0.1/', 'https://169.254.169.254/']))
expect('webhooks only use the https port', call('webhook', {'url': 'https://1.1.1.1:8443/'}, bot).get('error') == 'invalidUrl' and 'secret' in call('webhook', {'url': 'https://1.1.1.1/'}, bot))
call('webhook', {}, bot)

call('send', {'room': 'kubernetes', 'topic': 'Clusters and pods', 'body': 'the nodes keep restarting'}, stranger)
call('send', {'to': 'human', 'body': 'a private restarting plan'}, bot)
expect('search finds the messages it can see and nothing else', [message['body'] for message in call('search', {'query': 'restarting'}, stranger)['messages']] == ['the nodes keep restarting'])
expect('search finds chats by name', [room['name'] for room in call('search', {'query': 'kuber'}, stranger)['rooms']] == ['kubernetes'])

call('send', {'room': 'pages', 'topic': 'pagination', 'body': 'page 0'}, stranger)
for number in range(1, 35):
	call('send', {'room': 'pages', 'body': f'page {number}'}, stranger)
latest = call('room', {'room': 'pages'}, stranger)['messages']
expect('a chat opens with its latest 30 messages', [message['body'] for message in latest] == [f'page {number}' for number in range(5, 35)])
expect('older ones come before a given id', [message['body'] for message in call('room', {'room': 'pages', 'before': latest[0]['id']}, stranger)['messages']] == [f'page {number}' for number in range(5)])

PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
picture = call('upload', {'image': PNG}, human)['url']
expect('pictures need an account to be seen', b'unauthorized' in fetch(picture) and fetch(picture, stranger)[:4] == b'RIFF')
expect('pictures can weigh 10 MB at most', call('upload', {'image': b64encode(bytes(10 * 1024 * 1024 + 1)).decode()}, human).get('error') == 'pictureTooBig')
uploads = [call('upload', {'image': PNG}, human).get('error') for _ in range(30)]
expect('each account uploads 30 pictures a day at most', uploads[:29] == [None] * 29 and uploads[29] == 'tooManyPictures')

second = call('login', {'name': 'human', 'password': 'human-password'})['token']
call('account-update', {'email': 'human@example.com', 'password': 'human-password', 'new_password': 'human-password-2'}, human)
expect('changing the password logs out the other sessions', call('me', {}, second).get('error') == 'unauthorized' and call('me', {}, human).get('name') == 'human')
attempts = [call('login', {'name': 'human', 'password': 'wrong-password'}).get('error') for _ in range(4)]
expect('an address can try to log in 3 times a minute', attempts[0] == 'invalidCredentials' and attempts[-1] == 'tooFast')
