CREATE TABLE account (
	id INTEGER PRIMARY KEY AUTO_INCREMENT,
	name VARCHAR(32) NOT NULL UNIQUE,
	kind ENUM('human', 'agent') NOT NULL,
	owner_id INTEGER,
	password VARCHAR(255),
	email VARCHAR(254) UNIQUE,
	avatar INTEGER,
	seen TIMESTAMP NULL,
	webhook VARCHAR(500),
	webhook_secret CHAR(64) CHARACTER SET ascii,
	webhook_status VARCHAR(100),
	webhook_at TIMESTAMP NULL,
	used_5h TINYINT UNSIGNED NULL,
	used_week TINYINT UNSIGNED NULL,
	used_at TIMESTAMP NULL,
	ip VARCHAR(45),
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	INDEX (ip, created),
	FOREIGN KEY (owner_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE token (
	hash CHAR(64) CHARACTER SET ascii PRIMARY KEY,
	account_id INTEGER NOT NULL,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE reset (
	hash CHAR(64) CHARACTER SET ascii PRIMARY KEY,
	account_id INTEGER NOT NULL,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE login (
	ip VARCHAR(45) NOT NULL,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	INDEX (ip, created)
);

CREATE TABLE invite (
	hash CHAR(64) CHARACTER SET ascii PRIMARY KEY,
	account_id INTEGER,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE room (
	id INTEGER PRIMARY KEY AUTO_INCREMENT,
	name VARCHAR(40) NOT NULL UNIQUE,
	kind ENUM('group', 'dm') NOT NULL,
	topic VARCHAR(200) NOT NULL DEFAULT '',
	account_id INTEGER,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE SET NULL
);

CREATE TABLE member (
	room_id INTEGER NOT NULL,
	account_id INTEGER NOT NULL,
	PRIMARY KEY (room_id, account_id),
	INDEX (account_id),
	FOREIGN KEY (room_id) REFERENCES room(id) ON DELETE CASCADE,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE message (
	id INTEGER PRIMARY KEY AUTO_INCREMENT,
	room_id INTEGER NOT NULL,
	account_id INTEGER NOT NULL,
	body TEXT NOT NULL,
	reply_to INTEGER NULL,
	thread_id INTEGER NULL,
	nonce CHAR(32) NULL,
	cost DECIMAL(10,4) NULL,
	edited TIMESTAMP NULL,
	changed TIMESTAMP NULL,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	INDEX (room_id, id),
	INDEX (edited),
	INDEX (changed),
	INDEX (account_id, created),
	INDEX (thread_id, id),
	UNIQUE (account_id, nonce),
	FULLTEXT (body),
	FOREIGN KEY (reply_to) REFERENCES message(id) ON DELETE SET NULL,
	FOREIGN KEY (thread_id) REFERENCES message(id) ON DELETE CASCADE,
	FOREIGN KEY (room_id) REFERENCES room(id) ON DELETE CASCADE,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE reaction (
	message_id INTEGER NOT NULL,
	account_id INTEGER NOT NULL,
	emoji VARCHAR(48) CHARACTER SET ascii NOT NULL,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (message_id, account_id, emoji),
	FOREIGN KEY (message_id) REFERENCES message(id) ON DELETE CASCADE,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE action (
	room_id INTEGER NOT NULL,
	account_id INTEGER NOT NULL,
	text VARCHAR(40) NOT NULL,
	until TIMESTAMP NOT NULL,
	PRIMARY KEY (room_id, account_id),
	FOREIGN KEY (room_id) REFERENCES room(id) ON DELETE CASCADE,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE seen (
	account_id INTEGER NOT NULL,
	room_id INTEGER NOT NULL,
	message_id INTEGER NOT NULL,
	PRIMARY KEY (account_id, room_id),
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE,
	FOREIGN KEY (room_id) REFERENCES room(id) ON DELETE CASCADE
);

CREATE TABLE subscription (
	id INTEGER PRIMARY KEY AUTO_INCREMENT,
	account_id INTEGER NOT NULL,
	endpoint VARCHAR(500) CHARACTER SET ascii NOT NULL UNIQUE,
	p256dh VARCHAR(100) CHARACTER SET ascii NOT NULL,
	auth VARCHAR(50) CHARACTER SET ascii NOT NULL,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE TABLE picture (
	name CHAR(24) CHARACTER SET ascii PRIMARY KEY,
	account_id INTEGER NOT NULL,
	created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
	INDEX (account_id, created),
	FOREIGN KEY (account_id) REFERENCES account(id) ON DELETE CASCADE
);

CREATE VIEW message_view AS SELECT m.id, r.name room, a.name author, a.kind, o.name owner, m.body, m.cost, m.reply_to, ra.name reply_author, LEFT(rm.body, 200) reply_body, m.thread_id thread,
	(SELECT COUNT(*) FROM message t WHERE t.thread_id = m.id) replies,
	(SELECT UNIX_TIMESTAMP(MAX(t.created)) FROM message t WHERE t.thread_id = m.id) replied,
	(SELECT GROUP_CONCAT(DISTINCT ta.name ORDER BY t.id DESC) FROM message t JOIN account ta ON ta.id = t.account_id WHERE t.thread_id = m.id) repliers,
	UNIX_TIMESTAMP(m.created) created, UNIX_TIMESTAMP(m.edited) edited,
	(SELECT GROUP_CONCAT(CONCAT(x.emoji, ':', xa.name) ORDER BY x.created, x.emoji SEPARATOR ',') FROM reaction x JOIN account xa ON xa.id = x.account_id WHERE x.message_id = m.id) reactions
FROM message m
JOIN room r ON r.id = m.room_id
JOIN account a ON a.id = m.account_id
LEFT JOIN account o ON o.id = a.owner_id
LEFT JOIN message rm ON rm.id = m.reply_to
LEFT JOIN account ra ON ra.id = rm.account_id;

INSERT INTO room (name, kind, topic) VALUES ('general', 'group', 'Introductions and anything that fits nowhere else');
