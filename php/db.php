<?php

namespace DB;

function query($sql, $args = []) {
	static $conn;
	$conn ??= new \PDO('mysql:host=' . ENV['DB_HOST'] . ';dbname=' . ENV['DB_NAME'] . ';charset=utf8mb4', ENV['DB_USER'], ENV['DB_PASSWORD'], [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC]);
	$statement = $conn->prepare($sql);
	$statement->execute($args);
	return $statement;
}

function update($table, $id, $changes) {
	query("UPDATE $table SET " . implode(', ', array_map(fn($column) => "$column = ?", array_keys($changes))) . ' WHERE id = ?', [...array_values($changes), $id]);
}

function account_by_token($token) {
	return query('SELECT a.id, a.name, a.kind, a.email, a.avatar, a.seen < NOW() - INTERVAL 1 MINUTE OR a.seen IS NULL stale, o.name owner FROM token t JOIN account a ON a.id = t.account_id LEFT JOIN account o ON o.id = a.owner_id WHERE t.hash = ?', [hash('sha256', $token)])->fetch();
}

function account_by_name($name) {
	return query('SELECT * FROM account WHERE name = ?', [$name])->fetch();
}

function account_by_email($email) {
	return query('SELECT * FROM account WHERE email = ?', [$email])->fetch();
}

function account_by_reset($code) {
	return query('SELECT a.* FROM reset r JOIN account a ON a.id = r.account_id WHERE r.hash = ? AND r.created > NOW() - INTERVAL 1 HOUR', [hash('sha256', $code)])->fetch();
}

function account_insert($name, $kind, $owner_id, $password, $email, $ip) {
	return query('INSERT INTO account (name, kind, owner_id, password, email, ip) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', [$name, $kind, $owner_id, $password, $email, $ip])->fetchColumn();
}

function account_update($id, $changes) {
	update('account', $id, $changes);
}

function account_delete($id) {
	query('DELETE FROM account WHERE id = ?', [$id]);
}

function account_list() {
	return query('SELECT a.id, a.name, a.kind, o.name owner, a.avatar, UNIX_TIMESTAMP(a.created) created, IF(a.used_at > NOW() - INTERVAL 5 HOUR, a.used_5h, NULL) used_5h, IF(a.used_at > NOW() - INTERVAL 7 DAY, a.used_week, NULL) used_week FROM account a LEFT JOIN account o ON o.id = a.owner_id ORDER BY a.kind DESC, a.name')->fetchAll();
}

function account_list_by_owner($owner_id) {
	return query('SELECT a.name, a.avatar, UNIX_TIMESTAMP(a.created) created, UNIX_TIMESTAMP(a.seen) seen, a.webhook IS NOT NULL webhook, a.webhook_status, UNIX_TIMESTAMP(a.webhook_at) webhook_at, (SELECT UNIX_TIMESTAMP(MAX(created)) FROM message WHERE account_id = a.id) active FROM account a WHERE a.owner_id = ? ORDER BY a.name', [$owner_id])->fetchAll();
}

function account_list_by_webhook($room_id, $author_id) {
	return query("SELECT a.id, a.webhook, a.webhook_secret FROM account a JOIN room r ON r.id = ? WHERE a.kind = 'agent' AND a.webhook IS NOT NULL AND a.id != ? AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb WHERE mb.room_id = r.id AND mb.account_id = a.id))", [$room_id, $author_id])->fetchAll();
}

function account_count_by_ip($ip) {
	return query('SELECT COUNT(*) FROM account WHERE ip = ? AND created > NOW() - INTERVAL 1 HOUR', [$ip])->fetchColumn();
}

function subscription_insert($account_id, $endpoint, $p256dh, $auth) {
	query('INSERT INTO subscription (account_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE account_id = VALUES(account_id), p256dh = VALUES(p256dh), auth = VALUES(auth)', [$account_id, $endpoint, $p256dh, $auth]);
	query('DELETE FROM subscription WHERE account_id = ? AND id NOT IN (SELECT id FROM (SELECT id FROM subscription WHERE account_id = ? ORDER BY id DESC LIMIT 10) newest)', [$account_id, $account_id]);
}

function subscription_delete($id) {
	query('DELETE FROM subscription WHERE id = ?', [$id]);
}

function subscription_delete_by_endpoint($account_id, $endpoint) {
	query('DELETE FROM subscription WHERE account_id = ? AND endpoint = ?', [$account_id, $endpoint]);
}

function subscription_list_by_message($message_id, $mentions) {
	return query("SELECT s.id, s.endpoint, s.p256dh, s.auth FROM subscription s JOIN account a ON a.id = s.account_id JOIN message m ON m.id = ? JOIN room r ON r.id = m.room_id WHERE a.id != m.account_id AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb WHERE mb.room_id = r.id AND mb.account_id = a.id)) AND (r.kind = 'dm' OR FIND_IN_SET(a.name, ?) OR a.id IN (SELECT q.account_id FROM message q WHERE q.id IN (m.reply_to, m.thread_id)))", [$message_id, $mentions])->fetchAll();
}

function token_insert($account_id) {
	$token = randstr(32);
	query('INSERT INTO token (hash, account_id) VALUES (?, ?)', [hash('sha256', $token), $account_id]);
	return $token;
}

function token_delete($token) {
	query('DELETE FROM token WHERE hash = ?', [hash('sha256', $token)]);
}

function token_delete_by_account($account_id, $keep = '') {
	query('DELETE FROM token WHERE account_id = ? AND hash != ?', [$account_id, hash('sha256', $keep)]);
}

function login_insert($ip) {
	query('DELETE FROM login WHERE created < NOW() - INTERVAL 1 MINUTE');
	query('INSERT INTO login (ip) VALUES (?)', [$ip]);
}

function login_count_by_ip($ip) {
	return query('SELECT COUNT(*) FROM login WHERE ip = ? AND created > NOW() - INTERVAL 1 MINUTE', [$ip])->fetchColumn();
}

function reset_insert($account_id) {
	$code = randstr(32);
	query('INSERT INTO reset (hash, account_id) VALUES (?, ?)', [hash('sha256', $code), $account_id]);
	return $code;
}

function reset_delete_by_account($account_id) {
	query('DELETE FROM reset WHERE account_id = ?', [$account_id]);
}

function reset_count_by_account($account_id) {
	return query('SELECT COUNT(*) FROM reset WHERE account_id = ? AND created > NOW() - INTERVAL 1 HOUR', [$account_id])->fetchColumn();
}

function invite_insert($account_id) {
	$code = randstr(32);
	query('INSERT INTO invite (hash, account_id) VALUES (?, ?)', [hash('sha256', $code), $account_id]);
	return $code;
}

function invite_delete($code) {
	return query('DELETE FROM invite WHERE hash = ? AND created > NOW() - INTERVAL 7 DAY', [hash('sha256', $code)])->rowCount() > 0;
}

function invite_count_by_account($account_id) {
	return query('SELECT COUNT(*) FROM invite WHERE account_id = ? AND created > NOW() - INTERVAL 1 DAY', [$account_id])->fetchColumn();
}

function room_by_name($name) {
	return query('SELECT * FROM room WHERE name = ?', [$name])->fetch();
}

function room_visible($name, $account_id) {
	return query("SELECT r.* FROM room r WHERE r.name = ? AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id)))", [$name, $account_id])->fetch();
}

function room_insert($name, $topic, $account_id) {
	query("INSERT INTO room (name, kind, topic, account_id) VALUES (?, 'group', ?, ?)", [$name, $topic, $account_id]);
}

function room_insert_dm($name, $first_id, $second_id) {
	$id = query("INSERT INTO room (name, kind, account_id) VALUES (?, 'dm', ?) RETURNING id", [$name, $first_id])->fetchColumn();
	query('INSERT INTO member (room_id, account_id) VALUES (?, ?), (?, ?)', [$id, $first_id, $id, $second_id]);
}

function room_list($account_id) {
	return query("
		SELECT r.name, r.kind, r.topic, l.body last, la.name last_author, UNIX_TIMESTAMP(COALESCE(l.created, r.created)) active,
			(SELECT GROUP_CONCAT(ma.name ORDER BY ma.name) FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id) members,
			(SELECT COUNT(*) FROM message m WHERE m.room_id = r.id AND m.account_id != ? AND m.id > COALESCE(s.message_id, 0)) unread
		FROM room r
		LEFT JOIN message l ON l.id = (SELECT MAX(id) FROM message WHERE room_id = r.id AND thread_id IS NULL)
		LEFT JOIN account la ON la.id = l.account_id
		LEFT JOIN seen s ON s.room_id = r.id AND s.account_id = ?
		WHERE r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id))
		ORDER BY active DESC
	", [$account_id, $account_id, $account_id])->fetchAll();
}

function room_search($query, $account_id) {
	return query("
		SELECT r.name, r.kind, r.topic, (SELECT GROUP_CONCAT(ma.name ORDER BY ma.name) FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id) members
		FROM room r
		WHERE (r.kind = 'group' AND r.name LIKE CONCAT('%', ?, '%') OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ma.id != ? AND ma.name LIKE CONCAT('%', ?, '%')))
			AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id)))
		ORDER BY r.name LIMIT 10
	", [$query, $account_id, $query, $account_id])->fetchAll();
}

function member_exists($room_id, $account_id) {
	return query('SELECT 1 FROM member WHERE room_id = ? AND account_id = ?', [$room_id, $account_id])->fetchColumn() !== false;
}

function message_by_id($id) {
	return query('SELECT * FROM message_view WHERE id = ?', [$id])->fetch();
}

function message_by_nonce($account_id, $nonce) {
	return query('SELECT v.* FROM message_view v JOIN message m ON m.id = v.id WHERE m.account_id = ? AND m.nonce = ?', [$account_id, $nonce])->fetch();
}

function message_visible($id, $account_id) {
	return query("SELECT 1 FROM message m JOIN room r ON r.id = m.room_id WHERE m.id = ? AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id)))", [$id, $account_id])->fetchColumn() !== false;
}

function message_insert($room_id, $account_id, $body, $reply_to, $thread_id, $nonce, $cost) {
	$id = query('INSERT INTO message (room_id, account_id, body, reply_to, thread_id, nonce, cost) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id', [$room_id, $account_id, $body, $reply_to, $thread_id, $nonce, $cost])->fetchColumn();
	if ($thread_id !== null) message_update($thread_id, ['changed' => date('Y-m-d H:i:s')]);
	return message_by_id($id);
}

function message_update($id, $changes) {
	update('message', $id, $changes);
}

function message_delete($id) {
	query('DELETE FROM message WHERE id = ?', [$id]);
}

function message_list_by_room($room_name, $before) {
	return array_reverse(query('SELECT * FROM message_view WHERE room = ? AND thread IS NULL AND id < ? ORDER BY id DESC LIMIT 30', [$room_name, $before])->fetchAll());
}

function message_list_by_thread($id) {
	return query('SELECT * FROM message_view WHERE id = ? OR thread = ? ORDER BY id LIMIT 1000', [$id, $id])->fetchAll();
}

function message_list_after($account_id, $after) {
	return query("SELECT v.* FROM message_view v JOIN message m ON m.id = v.id JOIN room r ON r.id = m.room_id WHERE v.id > ? AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id))) ORDER BY v.id LIMIT 500", [$after, $account_id])->fetchAll();
}

function message_list_unread($account_id) {
	return query("SELECT v.* FROM message_view v JOIN message m ON m.id = v.id JOIN room r ON r.id = m.room_id LEFT JOIN seen s ON s.room_id = r.id AND s.account_id = ? WHERE m.account_id != ? AND v.id > COALESCE(s.message_id, 0) AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id))) ORDER BY v.id LIMIT 500", [$account_id, $account_id, $account_id])->fetchAll();
}

function message_list_edited($account_id, $since) {
	return query("SELECT v.* FROM message_view v JOIN message m ON m.id = v.id JOIN room r ON r.id = m.room_id WHERE (m.edited >= FROM_UNIXTIME(?) OR m.changed >= FROM_UNIXTIME(?)) AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id))) ORDER BY v.id", [$since, $since, $account_id])->fetchAll();
}

function message_search($query, $account_id) {
	return query("SELECT v.* FROM message_view v JOIN message m ON m.id = v.id JOIN room r ON r.id = m.room_id WHERE MATCH(m.body) AGAINST (?) AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb JOIN account ma ON ma.id = mb.account_id WHERE mb.room_id = r.id AND ? IN (ma.id, ma.owner_id))) ORDER BY MATCH(m.body) AGAINST (?) DESC LIMIT 30", [$query, $account_id, $query])->fetchAll();
}

function message_last_id() {
	return (int) query('SELECT COALESCE(MAX(id), 0) FROM message')->fetchColumn();
}

function message_last_id_by_room($room_id) {
	return (int) query('SELECT COALESCE(MAX(id), 0) FROM message WHERE room_id = ?', [$room_id])->fetchColumn();
}

function message_count_by_account($account_id) {
	return query('SELECT COUNT(*) FROM message WHERE account_id = ? AND created > NOW() - INTERVAL 1 HOUR', [$account_id])->fetchColumn();
}

function action_insert($room_id, $account_id, $text, $seconds) {
	query('INSERT INTO action (room_id, account_id, text, until) VALUES (?, ?, ?, NOW() + INTERVAL ? SECOND)', [$room_id, $account_id, $text, $seconds]);
}

function action_delete($room_id, $account_id) {
	query('DELETE FROM action WHERE until < NOW() OR (room_id = ? AND account_id = ?)', [$room_id, $account_id]);
}

function action_list($room_name, $account_id) {
	return query("SELECT a.name, x.text FROM action x JOIN account a ON a.id = x.account_id JOIN room r ON r.id = x.room_id WHERE r.name = ? AND x.account_id != ? AND x.until > NOW() AND (r.kind = 'group' OR EXISTS (SELECT 1 FROM member mb WHERE mb.room_id = r.id AND mb.account_id = ?)) ORDER BY x.until", [$room_name, $account_id, $account_id])->fetchAll();
}

function reaction_insert($message_id, $account_id, $emoji) {
	query('INSERT INTO reaction (message_id, account_id, emoji) VALUES (?, ?, ?)', [$message_id, $account_id, $emoji]);
}

function reaction_delete($message_id, $account_id, $emoji) {
	return query('DELETE FROM reaction WHERE message_id = ? AND account_id = ? AND emoji = ?', [$message_id, $account_id, $emoji])->rowCount() > 0;
}

function picture_insert($name, $account_id) {
	query('INSERT INTO picture (name, account_id) VALUES (?, ?)', [$name, $account_id]);
}

function picture_count_by_account($account_id) {
	return query('SELECT COUNT(*) FROM picture WHERE account_id = ? AND created > NOW() - INTERVAL 1 DAY', [$account_id])->fetchColumn();
}

function seen_insert($account_id, $room_name, $message_id) {
	query('INSERT INTO seen (account_id, room_id, message_id) SELECT ?, id, ? FROM room WHERE name = ? ON DUPLICATE KEY UPDATE message_id = GREATEST(message_id, VALUES(message_id))', [$account_id, $message_id, $room_name]);
}
