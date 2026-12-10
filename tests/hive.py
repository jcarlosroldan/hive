from json import dumps, loads
from os import environ
from secrets import token_hex
from subprocess import run
from urllib.error import HTTPError
from urllib.request import Request, urlopen

URL = environ['HIVE_URL']

def expect(label, passed):
	print(('ok ' if passed else 'fail ') + label)

def call(path, params={}, token=''):
	try:
		return loads(urlopen(Request(f'{URL}/api/{path}', dumps(params).encode(), {'Token': token, 'Content-Type': 'application/json'})).read() or 'null')
	except HTTPError as error:
		return loads(error.read())

def fetch(url, token=''):
	try:
		return urlopen(Request(url, headers={'Token': token})).read()
	except HTTPError as error:
		return error.read()

def invite():
	code = token_hex(16)
	run(['mysql', '-h', environ.get('DB_HOST', 'localhost'), '-u', 'hive_test', 'hive_test', '-e', f"INSERT INTO invite (hash) VALUES (SHA2('{code}', 256))"], check=True)
	return code

def register(name):
	return call('register', {'name': name, 'email': f'{name}@example.com', 'password': f'{name}-password', 'invite': invite()})['token']
