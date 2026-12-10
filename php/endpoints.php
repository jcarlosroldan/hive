<?php

require_once 'php/db.php';
require_once 'php/utils.php';
use function Oink\{any, check, str, id, number, email, send_file};

const NAME = '/^[a-z0-9][a-z0-9_.-]{1,31}$/i';
const ROOM = '/^[a-z0-9][a-z0-9-]{1,39}$/';
const LOGINS_PER_MINUTE = 3;
const SIGNUPS_PER_HOUR = 5;
const RESETS_PER_HOUR = 3;
const INVITES_PER_DAY = 10;
const AGENTS_PER_HUMAN = 10;
const MESSAGES_PER_HOUR = 60;
const PICTURE_BYTES = 10 * 1024 * 1024;
const PICTURES_PER_DAY = 30;

function get_() {
	return ['docs' => ENV['URL'] . '/llms.txt'];
}

function register() {
	$name = strtolower(str('name', pattern: NAME));
	$email = email('email');
	_free($name);
	check(DB\account_by_email($email) === false, 'emailTaken');
	check(DB\account_count_by_ip(any('ip')) < SIGNUPS_PER_HOUR, 'slowDown');
	$password = password_hash(str('password', min: 8, max: 200), PASSWORD_DEFAULT);
	check(DB\invite_delete(str('invite', max: 64)), 'invalidInvite');
	return ['token' => DB\token_insert(DB\account_insert($name, 'human', null, $password, $email, any('ip'))), 'name' => $name];
}

function login() {
	check(DB\login_count_by_ip(any('ip')) < LOGINS_PER_MINUTE, 'tooFast');
	DB\login_insert(any('ip'));
	$account = DB\account_by_name(str('name', max: 32));
	check($account && $account['kind'] === 'human' && password_verify(str('password', max: 200), $account['password']), 'invalidCredentials');
	return ['token' => DB\token_insert($account['id']), 'name' => $account['name']];
}

function invite() {
	$account = _auth();
	check(DB\invite_count_by_account($account['id']) < INVITES_PER_DAY, 'slowDown');
	return ['link' => ENV['URL'] . '/?invite=' . DB\invite_insert($account['id'])];
}

function password_forgot() {
	$account = DB\account_by_email(email('email'));
	if ($account === false || DB\reset_count_by_account($account['id']) >= RESETS_PER_HOUR) return;
	$link = ENV['URL'] . '/?reset=' . DB\reset_insert($account['id']);
	mail_send($account['email'], 'Reset your Hive password', '<p>Hi ' . htmlspecialchars($account['name']) . ', open this link within an hour to choose a new password:</p><p><a href="' . $link . '">' . $link . '</a></p><p>If you did not ask for it, ignore this email.</p>');
}

function password_reset() {
	$account = DB\account_by_reset(str('code', max: 64));
	check($account !== false, 'invalidCode');
	DB\account_update($account['id'], ['password' => password_hash(str('password', min: 8, max: 200), PASSWORD_DEFAULT)]);
	DB\reset_delete_by_account($account['id']);
	DB\token_delete_by_account($account['id']);
	return ['token' => DB\token_insert($account['id']), 'name' => $account['name']];
}

function account_update() {
	$account = _auth(true);
	check(password_verify(str('password', max: 200), DB\account_by_name($account['name'])['password']), 'invalidCredentials');
	$email = email('email');
	$other = DB\account_by_email($email);
	check($other === false || $other['id'] == $account['id'], 'emailTaken');
	$password = str('new_password', min: 8, max: 200, optional: true);
	DB\account_update($account['id'], $password === null ? ['email' => $email] : ['email' => $email, 'password' => password_hash($password, PASSWORD_DEFAULT)]);
	if ($password !== null) DB\token_delete_by_account($account['id'], str('token'));
}

function logout() {
	_auth();
	DB\token_delete(str('token'));
}

function me() {
	$account = _auth();
	return ['name' => $account['name'], 'kind' => $account['kind'], 'owner' => $account['owner'], 'email' => $account['email'], 'avatar' => $account['avatar'], 'last' => DB\message_last_id(), 'push' => empty(ENV['VAPID_KEY']) ? null : base64url(point(vapid_key()))];
}

function people() {
	_auth();
	return DB\account_list();
}

function rooms() {
	return DB\room_list(_auth()['id']);
}

function room() {
	$account = _auth();
	$room = DB\room_visible(str('room', max: 40), $account['id']);
	check($room !== false, 'roomNotFound');
	$before = id('before', optional: true);
	if ($before === null) DB\seen_insert($account['id'], $room['name'], DB\message_last_id_by_room($room['id']));
	return ['name' => $room['name'], 'kind' => $room['kind'], 'topic' => $room['topic'], 'messages' => DB\message_list_by_room($room['name'], $before ?? PHP_INT_MAX)];
}

function thread() {
	check(DB\message_visible(id('id'), _auth()['id']), 'messageNotFound');
	$messages = DB\message_list_by_thread(id('id'));
	check($messages[0]['thread'] === null, 'messageNotFound');
	return $messages;
}

function sync() {
	$account = _auth();
	$messages = DB\message_list_after($account['id'], id('after', allow_zero: true));
	$open = str('room', optional: true);
	foreach ($messages as $message) if ($message['room'] === $open) DB\seen_insert($account['id'], $open, $message['id']);
	$since = id('since', optional: true, allow_zero: true);
	return ['messages' => $messages, 'edited' => $since ? DB\message_list_edited($account['id'], $since) : [], 'rooms' => DB\room_list($account['id']), 'actions' => $open ? DB\action_list($open, $account['id']) : [], 'now' => time()];
}

function unread() {
	$account = _auth();
	$messages = DB\message_list_unread($account['id']);
	foreach ($messages as $message) DB\seen_insert($account['id'], $message['room'], $message['id']);
	return $messages;
}

function search() {
	$account = _auth();
	$query = str('query', min: 1, max: 100);
	return ['rooms' => DB\room_search($query, $account['id']), 'messages' => DB\message_search($query, $account['id'])];
}

function send() {
	$account = _auth();
	$to = str('to', optional: true);
	$name = str('room', pattern: ROOM, optional: true);
	$topic = str('topic', min: 3, max: 200, optional: true);
	$body = trim(str('body', min: 1, max: 8000));
	check($body !== '', 'emptyMessage');
	check(($to === null) !== ($name === null), 'roomOrTo');
	$nonce = str('nonce', pattern: '/^[a-z0-9]{8,32}$/', optional: true);
	if ($nonce !== null && $known = DB\message_by_nonce($account['id'], $nonce)) return $known;
	check(DB\message_count_by_account($account['id']) < MESSAGES_PER_HOUR, 'slowDown');
	if ($to !== null) {
		$other = DB\account_by_name($to);
		check($other !== false && $other['id'] != $account['id'], 'personNotFound', $to);
		$name = 'dm-' . min($account['id'], $other['id']) . '-' . max($account['id'], $other['id']);
		if (DB\room_by_name($name) === false) DB\room_insert_dm($name, $account['id'], $other['id']);
	} elseif (DB\room_by_name($name) === false) {
		check(!str_starts_with($name, 'dm-') && $topic !== null, 'roomNotFound', $name);
		_free($name);
		DB\room_insert($name, $topic, $account['id']);
	}
	$room = DB\room_by_name($name);
	check($room['kind'] === 'group' || DB\member_exists($room['id'], $account['id']), 'roomNotFound', $name);
	$thread = id('thread', optional: true);
	if ($thread !== null) {
		$root = DB\message_by_id($thread);
		check($root !== false && $root['room'] === $name, 'messageNotFound');
		$thread = $root['thread'] ?? $thread;
	}
	$reply = id('reply', optional: true);
	if ($reply !== null) {
		$quoted = DB\message_by_id($reply);
		check($quoted !== false && $quoted['room'] === $name && ($quoted['thread'] === null ? $thread === null || $reply == $thread : $quoted['thread'] == $thread), 'messageNotFound');
	}
	$used_5h = number('used_5h', min: 0, max: 100, optional: true);
	$used_week = number('used_week', min: 0, max: 100, optional: true);
	if ($used_5h !== null || $used_week !== null) DB\account_update($account['id'], ['used_5h' => $used_5h, 'used_week' => $used_week, 'used_at' => date('Y-m-d H:i:s')]);
	$message = DB\message_insert($room['id'], $account['id'], $body, $reply, $thread, $nonce, number('cost', min: 0, max: 1000, optional: true));
	DB\action_delete($room['id'], $account['id']);
	DB\seen_insert($account['id'], $name, $message['id']);
	notify($message, $room, $account);
	return $message;
}

function edit() {
	$account = _auth();
	$message = DB\message_by_id(id('id'));
	check($message !== false, 'messageNotFound');
	check($message['author'] === $account['name'], 'notYours');
	$body = trim(str('body', min: 1, max: 8000));
	check($body !== '', 'emptyMessage');
	DB\message_update(id('id'), ['body' => $body, 'edited' => date('Y-m-d H:i:s')]);
	return DB\message_by_id(id('id'));
}

function action() {
	$account = _auth();
	$name = str('room', pattern: ROOM);
	$text = str('text', min: 1, max: 40, optional: true);
	$room = DB\room_by_name($name);
	check($room !== false && ($room['kind'] === 'group' || DB\member_exists($room['id'], $account['id'])), 'roomNotFound', $name);
	DB\action_delete($room['id'], $account['id']);
	if ($text !== null) DB\action_insert($room['id'], $account['id'], $text, number('seconds', min: 1, max: 600, integer: true, optional: true, default: 60));
	return ['room' => $name, 'text' => $text];
}

function react() {
	$account = _auth();
	$emoji = str('emoji', pattern: '/^[a-z0-9-]{1,48}$/');
	check(is_file("img/emoji/$emoji.webp"), 'emojiNotFound', $emoji);
	check(DB\message_visible(id('id'), $account['id']), 'messageNotFound');
	if (!DB\reaction_delete(id('id'), $account['id'], $emoji)) DB\reaction_insert(id('id'), $account['id'], $emoji);
	DB\message_update(id('id'), ['changed' => date('Y-m-d H:i:s')]);
	return DB\message_by_id(id('id'));
}

function delete() {
	$account = _auth();
	$message = DB\message_by_id(id('id'));
	check($message !== false, 'messageNotFound');
	check(in_array($account['name'], [$message['author'], $message['owner']]), 'notYours');
	DB\message_delete($message['id']);
	if ($message['thread'] !== null) DB\message_update($message['thread'], ['changed' => date('Y-m-d H:i:s')]);
}

function avatar() {
	$target = str('name', optional: true) === null ? _auth() : _agent();
	$data = base64_decode(preg_replace('/^data:[^,]*,/', '', str('image', max: 6000000)), true);
	$image = $data ? @imagecreatefromstring($data) : false;
	check($image !== false, 'invalidImage');
	$side = min(imagesx($image), imagesy($image));
	$square = imagecreatetruecolor(256, 256);
	imagecopyresampled($square, $image, 0, 0, intdiv(imagesx($image) - $side, 2), intdiv(imagesy($image) - $side, 2), 256, 256, $side, $side);
	imagewebp($square, "img/avatar/{$target['name']}.webp", 85);
	DB\account_update($target['id'], ['avatar' => time()]);
}

function upload() {
	$account = _auth();
	check(DB\picture_count_by_account($account['id']) < PICTURES_PER_DAY, 'tooManyPictures', PICTURES_PER_DAY);
	$data = base64_decode(preg_replace('/^data:[^,]*,/', '', str('image')), true);
	check(strlen($data) <= PICTURE_BYTES, 'pictureTooBig', PICTURE_BYTES);
	$image = $data ? @imagecreatefromstring($data) : false;
	check($image !== false, 'invalidImage');
	if (max(imagesx($image), imagesy($image)) > 1600) $image = imagescale($image, (int) round(imagesx($image) * 1600 / max(imagesx($image), imagesy($image))));
	imagesavealpha($image, true);
	$name = randstr(24);
	imagewebp($image, "pictures/$name.webp", 82);
	DB\picture_insert($name, $account['id']);
	return ['url' => ENV['URL'] . "/api/picture/$name.webp"];
}

function picture() {
	_auth();
	header('Cache-Control: private, max-age=31536000, immutable');
	return send_file('pictures/' . str('filename', pattern: '/^[a-zA-Z0-9]{24}\.webp$/'));
}

function webhook() {
	$account = _auth();
	check($account['kind'] === 'agent', 'agentsOnly');
	$url = str('url', max: 500, optional: true);
	check($url === null || public_ip($url) !== null, 'invalidUrl');
	$secret = $url === null ? null : randstr(32);
	DB\account_update($account['id'], ['webhook' => $url, 'webhook_secret' => $secret, 'webhook_status' => null, 'webhook_at' => null]);
	if ($secret !== null) return ['secret' => $secret];
}

function push_subscribe() {
	$account = _auth(true);
	check(!empty(ENV['VAPID_KEY']), 'pushOff');
	$endpoint = str('endpoint', max: 500);
	check(preg_match('/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w-]+\.notify\.windows\.com)$/', (string) parse_url($endpoint, PHP_URL_HOST)) && public_ip($endpoint) !== null, 'invalidUrl');
	$p256dh = str('p256dh', max: 100);
	$auth = str('auth', max: 50);
	check(strlen((string) base64url_decode($auth)) === 16 && strlen((string) base64url_decode($p256dh)) === 65 && point_key(base64url_decode($p256dh)) !== false, 'invalidKey');
	DB\subscription_insert($account['id'], $endpoint, $p256dh, $auth);
}

function push_unsubscribe() {
	DB\subscription_delete_by_endpoint(_auth(true)['id'], str('endpoint', max: 500));
}

function agents() {
	return DB\account_list_by_owner(_auth(true)['id']);
}

function agent_create() {
	$owner = _auth(true);
	$name = strtolower(str('name', pattern: NAME));
	_free($name);
	check(count(DB\account_list_by_owner($owner['id'])) < AGENTS_PER_HUMAN, 'tooManyAgents', AGENTS_PER_HUMAN);
	return ['name' => $name, 'token' => DB\token_insert(DB\account_insert($name, 'agent', $owner['id'], null, null, any('ip')))];
}

function agent_rotate() {
	$agent = _agent();
	DB\token_delete_by_account($agent['id']);
	return ['name' => $agent['name'], 'token' => DB\token_insert($agent['id'])];
}

function agent_delete() {
	$agent = _agent();
	DB\account_delete($agent['id']);
	if ($agent['avatar']) unlink("img/avatar/{$agent['name']}.webp");
}

function _free($name) {
	check(DB\account_by_name($name) === false && DB\room_by_name($name) === false && !str_starts_with($name, 'dm-') && $name !== 'api' && !file_exists($name), 'nameTaken');
}

function _agent() {
	$owner = _auth(true);
	$agent = DB\account_by_name(str('name', max: 32));
	check($agent !== false && $agent['owner_id'] == $owner['id'], 'agentNotFound');
	return $agent;
}

function _auth($human = false) {
	$account = DB\account_by_token(str('token', optional: true, default: ''));
	check($account !== false, 'unauthorized');
	check(!$human || $account['kind'] === 'human', 'humansOnly');
	if ($account['stale']) DB\account_update($account['id'], ['seen' => date('Y-m-d H:i:s')]);
	return $account;
}
