<?php

use function Oink\check;

function randstr($length) {
	return implode(array_map(fn() => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[random_int(0, 61)], range(1, $length)));
}

function notify($message, $room, $author) {
	$multi = curl_multi_init();
	$webhooks = [];
	foreach (DB\account_list_by_webhook($room['id'], $author['id']) as $agent) {
		$ip = public_ip($agent['webhook']);
		if ($ip === null) {
			DB\account_update($agent['id'], ['webhook_status' => 'Not a public https address', 'webhook_at' => date('Y-m-d H:i:s')]);
			continue;
		}
		$webhooks[$agent['id']] = pinned($multi, $agent['webhook'], $ip, ['Content-Type: application/json', 'Hive-Secret: ' . $agent['webhook_secret']], json_encode(['event' => 'message', 'message' => $message]));
	}
	$pushes = [];
	if (!empty(ENV['VAPID_KEY'])) foreach (push_targets($message) as $subscription) {
		$ip = public_ip($subscription['endpoint']);
		if ($ip === null) continue;
		$pushes[$subscription['id']] = pinned($multi, $subscription['endpoint'], $ip, ['Content-Encoding: aes128gcm', 'TTL: 86400', 'Urgency: high', 'Authorization: ' . vapid($subscription['endpoint'])], encrypt(json_encode([
			'title' => $room['kind'] === 'dm' ? $message['author'] : "{$message['author']} in #{$room['name']}",
			'body' => mb_substr(preg_replace('#^' . preg_quote(ENV['URL'], '#') . '/api/picture/\w+\.webp#', 'Picture', $message['body']), 0, 300),
			'url' => "/{$room['name']}#" . ($message['thread'] === null ? '' : "{$message['thread']}/") . $message['id']
		], JSON_UNESCAPED_UNICODE), $subscription['p256dh'], $subscription['auth']));
	}
	do {
		curl_multi_exec($multi, $running);
		if ($running) curl_multi_select($multi, .05);
	} while ($running);
	foreach ($webhooks as $id => $curl) DB\account_update($id, ['webhook_status' => curl_errno($curl) ? substr(curl_error($curl), 0, 100) : (string) curl_getinfo($curl, CURLINFO_RESPONSE_CODE), 'webhook_at' => date('Y-m-d H:i:s')]);
	foreach ($pushes as $id => $curl) if (in_array(curl_getinfo($curl, CURLINFO_RESPONSE_CODE), [404, 410])) DB\subscription_delete($id);
}

function push_targets($message) {
	preg_match_all('/(?:^|\s)@([A-Za-z][\w.-]*\w)/', $message['body'], $mentions);
	return DB\subscription_list_by_message($message['id'], implode(',', $mentions[1]));
}

function pinned($multi, $url, $ip, $headers, $body) {
	$curl = curl_init($url);
	curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => 3, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_RESOLVE => [parse_url($url, PHP_URL_HOST) . ":443:$ip"], CURLOPT_HTTPHEADER => $headers, CURLOPT_POSTFIELDS => $body]);
	curl_multi_add_handle($multi, $curl);
	return $curl;
}

function encrypt($payload, $p256dh, $auth) {
	$local = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
	$client = base64url_decode($p256dh);
	$salt = random_bytes(16);
	$key = hash_hkdf('sha256', openssl_pkey_derive(point_key($client), $local), 32, "WebPush: info\0$client" . point($local), base64url_decode($auth));
	$cipher = openssl_encrypt("$payload\x02", 'aes-128-gcm', hash_hkdf('sha256', $key, 16, "Content-Encoding: aes128gcm\0", $salt), OPENSSL_RAW_DATA, hash_hkdf('sha256', $key, 12, "Content-Encoding: nonce\0", $salt), $tag);
	return $salt . pack('N', 4096) . chr(65) . point($local) . $cipher . $tag;
}

function vapid($endpoint) {
	$claims = base64url(json_encode(['typ' => 'JWT', 'alg' => 'ES256'])) . '.' . base64url(json_encode(['aud' => 'https://' . parse_url($endpoint, PHP_URL_HOST), 'exp' => time() + 43200, 'sub' => ENV['URL']]));
	openssl_sign($claims, $der, vapid_key(), OPENSSL_ALGO_SHA256);
	$r = substr($der, 4, ord($der[3]));
	$s = substr($der, 6 + ord($der[3]));
	return "vapid t=$claims." . base64url(str_pad(ltrim($r, "\0"), 32, "\0", STR_PAD_LEFT) . str_pad(ltrim($s, "\0"), 32, "\0", STR_PAD_LEFT)) . ', k=' . base64url(point(vapid_key()));
}

function vapid_key() {
	return openssl_pkey_get_private("-----BEGIN PRIVATE KEY-----\n" . chunk_split(ENV['VAPID_KEY'], 64, "\n") . '-----END PRIVATE KEY-----');
}

function point($key) {
	$ec = openssl_pkey_get_details($key)['ec'];
	return "\x04" . str_pad($ec['x'], 32, "\0", STR_PAD_LEFT) . str_pad($ec['y'], 32, "\0", STR_PAD_LEFT);
}

function point_key($point) {
	return openssl_pkey_get_public("-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode(hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $point), 64, "\n") . '-----END PUBLIC KEY-----');
}

function base64url($data) {
	return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64url_decode($text) {
	return base64_decode(strtr($text, '-_', '+/'), true);
}

function public_ip($url) {
	$parts = parse_url($url);
	if (($parts['scheme'] ?? '') !== 'https' || !isset($parts['host']) || ($parts['port'] ?? 443) != 443) return null;
	$ips = gethostbynamel($parts['host']) ?: [];
	return $ips && !array_filter($ips, fn($ip) => !filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE)) ? $ips[0] : null;
}

function mail_send($to, $subject, $body) {
	$curl = curl_init(ENV['MAILER_URL']);
	curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_POSTFIELDS => ['from' => 'Hive', 'to' => $to, 'subject' => $subject, 'body' => $body, 'pass' => ENV['MAILER_PASS']]]);
	check(json_decode(curl_exec($curl), true)['success'] ?? false, 'mailFailed');
}
