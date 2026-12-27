import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdsSecret, isSecretFile } from '../src/shared/secretFiles';
import { previewHow } from '../src/shared/filePreview';

test('secretFiles: environment files, keys and credentials are secrets by name', () => {
  for (const p of ['C:/p/.env', '/p/.env.local', '/p/.env.json', '/p/prod.env', '/p/.npmrc', '/p/.git-credentials', '/p/id_rsa', '/p/id_ed25519.txt', '/p/server.pem', 'C:\\p\\Server.KEY', '/p/x.p12', '/p/x.kdbx', '/p/credentials',
    '/p/credentials.json', '/p/client_secret_123.json', '/p/clientSecret.json', '/p/service-account.json', '/p/my_service_account_prod.json', '/p/secrets.yaml', '/p/passwords.csv', '/p/api_keys.txt', '/p/token.json', '/p/access-token.txt', '/p/auth.json', '/p/terraform.tfvars',
    '/p/alice_accessKeys.csv', '/p/rootkey.csv', '/p/github-token.txt', '/p/oauth-token.txt', '/p/token-prod.txt', '/p/kubeconfig.yaml', '/p/secrets.py', '/p/credentials.ts', 'C:\\p\\server.pem.'])
    assert.equal(isSecretFile(p), true, p);
});

test('secretFiles: a file in a folder that keeps keys is a secret, whatever its name', () => {
  for (const p of ['C:\\Users\\u\\.ssh\\config.txt', '/home/u/.aws/notes.md', '/home/u/.kube/config.yaml']) assert.equal(isSecretFile(p), true, p);
});

test('secretFiles: reports, code and data about such things are not', () => {
  for (const p of ['/p/report.md', '/p/secret-handling.md', '/p/passwords.html', '/p/secretFiles.ts', '/p/tokens-report.csv', '/p/design-tokens.json', '/p/environment.yaml', '/p/keyboard.json', '/p/env.md', '/p/monkey.txt', '/p/author.json', '/p/token-usage.csv', '/ssh/a.md'])
    assert.equal(isSecretFile(p), false, p);
});

test('secretFiles: a secret file has no preview of any kind', () => {
  for (const p of ['C:/p/.env', 'C:/p/.env.json', 'C:/p/secrets.yaml', 'C:/p/.ssh/shot.png', 'C:/p/credentials.csv']) assert.equal(previewHow(p), 'none', p);
  assert.equal(previewHow('C:/p/report.yaml'), 'text');
});

test('secretFiles: text with a private key or a known token is told by what it holds', () => {
  for (const k of ['RSA ', 'OPENSSH ', 'EC ', 'ENCRYPTED ', '']) assert.equal(holdsSecret(`# mine\n-----BEGIN ${k}PRIVATE KEY-----\nabc`), true);
  for (const k of [`AKIA${'A'.repeat(16)}`, `ghp_${'a'.repeat(36)}`, `sk-ant-${'a'.repeat(20)}`]) assert.equal(holdsSecret(`name,value\nmine,${k}\n`), true);
  for (const s of ['-----BEGIN CERTIFICATE-----', 'token: string', 'MAX_TOKEN=4096']) assert.equal(holdsSecret(s), false);
});
