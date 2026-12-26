import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const observed = read(new URL('./recovery/observed.json', import.meta.url));
const restored = read(new URL('./recovery/restored.json', import.meta.url));
const changes = read(new URL('./changes.json', import.meta.url));
const url = 'https://joaocaicaratradicao-default-rtdb.firebaseio.com/cardapio.json';

function validate() {
  assert.equal(observed.length, 200);
  assert.equal(restored.length, 259);
  assert.equal(new Set(restored.map(p => p.id)).size, restored.length);
  for (const p of restored) {
    assert.ok(p.nome && p.categoria && Number.isFinite(p.preco) && p.preco >= 0);
  }
  for (const c of changes) assert.equal(restored.find(p => p.id === c.id).preco, c.novo);
  for (const id of [415, 416, 417]) assert.deepEqual(restored.find(p => p.id === id), observed.find(p => p.id === id));
  assert.equal(restored.find(p => p.id === 9354).nome, 'Café Expresso');
  assert.equal(restored.find(p => p.id === 9354).preco, 7);
  assert.equal(restored.find(p => p.id === 9353).preco, 25);
}

function planFor(current) {
  if (isDeepStrictEqual(current, restored)) return { after: current, changed: false };
  if (!isDeepStrictEqual(current, observed)) throw new Error('Cardápio editado após a conferência; recuperação abortada sem escrita.');
  return { after: restored, changed: true };
}

async function request(options = {}) {
  if (!process.env.FIREBASE_ACCESS_TOKEN) throw new Error('Credencial ausente.');
  const r = await fetch(url, {
    ...options,
    headers: { Authorization: 'Bearer ' + process.env.FIREBASE_ACCESS_TOKEN, ...options.headers },
    signal: AbortSignal.timeout(30000)
  });
  if (!r.ok) throw new Error('Firebase HTTP ' + r.status + '; sem repetição de escrita.');
  return r;
}

validate();
const [mode, dir] = process.argv.slice(2);
if (mode === 'check') {
  assert.equal(planFor(observed).changed, true);
  assert.equal(planFor(restored).changed, false);
  const conflict = structuredClone(observed); conflict[0].preco += 1;
  assert.throws(() => planFor(conflict));
  console.log('Recuperação conferida: 259 itens, preços aprovados e três inclusões preservadas; conflito aborta.');
} else if (mode === 'prepare' && dir) {
  const r = await request({ headers: { 'X-Firebase-ETag': 'true' } });
  const before = await r.json(), etag = r.headers.get('etag'), plan = planFor(before);
  if (!etag) throw new Error('ETag ausente.');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, value] of Object.entries({ 'before.json': before, 'after.json': plan.after, 'plan.json': { etag, changed: plan.changed } })) {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  console.log('Backup e recuperação validados; somente /cardapio será gravado.');
} else if (mode === 'apply' && dir) {
  const before = read(path.join(dir, 'before.json')), after = read(path.join(dir, 'after.json')), plan = read(path.join(dir, 'plan.json'));
  const expected = planFor(before);
  assert.ok(plan.etag);
  assert.equal(plan.changed, expected.changed);
  assert.deepEqual(after, expected.after);
  if (plan.changed) await request({ method: 'PUT', headers: { 'If-Match': plan.etag, 'Content-Type': 'application/json' }, body: JSON.stringify(after) });
  const saved = await (await request()).json();
  assert.deepEqual(saved, restored);
  console.log('RECUPERADO E VERIFICADO: 259 itens; 43 preços aprovados; inclusões recentes preservadas. Mesas, pedidos e vendas não foram acessados.');
} else throw new Error('Uso: check ou prepare|apply diretório');
