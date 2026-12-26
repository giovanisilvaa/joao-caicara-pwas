import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changes, addition, transform, prepare, apply } from './update.mjs';
import { transform as discontinuedPromotion } from '../promo-sushi-20261106.mjs';

const source = () => [
  ...changes.map(({ anterior, novo, ...item }) => ({ ...item, preco: anterior, detalhePreservado: ['original'] })),
  { id: 65, nome: 'ovo frito', preco: 22, ativo: true },
  { id: 67, nome: 'ovo', preco: 25, ativo: true },
  { id: 339, nome: 'Hot Roll Salmão · 8 un.', preco: 42, ativo: true },
  { id: 9345, nome: 'Carapau', preco: 45, ativo: true }
];

test('only 43 approved prices and one new accompaniment change; input and other fields survive', () => {
  const original = source(), before = structuredClone(original);
  const plan = transform(original);
  assert.equal(plan.prices, 43);
  assert.equal(plan.added, 1);
  assert.deepEqual(original, before);
  assert.equal(plan.result.length, original.length + 1);
  for (let i = 0; i < original.length; i++) {
    const approved = changes.find(change => change.id === original[i].id);
    assert.deepEqual(plan.result[i], approved ? { ...original[i], preco: approved.novo } : original[i]);
  }
  assert.deepEqual(plan.result.at(-1), addition);
  assert.deepEqual(transform(plan.result), { result: plan.result, prices: 0, added: 0 });
});

test('object-shaped menus preserve keys and unrelated properties', () => {
  const input = Object.fromEntries(source().map((item, i) => [`key_${i}`, item]));
  const output = transform(input).result;
  for (const [key, item] of Object.entries(input)) assert.equal(output[key].id, item.id);
  assert.deepEqual(output.acompanhamento_20261226_9353, addition);
});

test('abort on unexpected prices, identities, duplicate IDs or missing targets', () => {
  for (const mutate of [
    x => { x[0].preco = 123.45; },
    x => { x[0].nome = 'Outro produto'; },
    x => { x[0].categoria = 'outros'; },
    x => { x[0].ativo = false; },
    x => x.push(structuredClone(x[0])),
    x => x.shift()
  ]) {
    const input = source(); mutate(input);
    assert.throws(() => transform(input));
  }
});

test('abort on occupied ID or existing broccoli rice under another ID', () => {
  assert.throws(() => transform([...source(), { ...addition, nome: 'Outro acompanhamento' }]));
  assert.throws(() => transform([...source(), { ...addition, id: 9354, nome: 'arroz com brocolis' }]));
});

test('discontinued promotion never transforms, even on Fridays', () => {
  assert.throws(() => discontinuedPromotion(source(), Date.parse('2027-01-01T15:00:00-03:00'), true), /encerrada/);
});

test('conditional write uses only /cardapio and does not retry HTTP 412', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardapio-test-'));
  const originalFetch = globalThis.fetch, originalToken = process.env.FIREBASE_ACCESS_TOKEN;
  process.env.FIREBASE_ACCESS_TOKEN = 'test-token';
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    assert.equal(url, 'https://joaocaicaratradicao-default-rtdb.firebaseio.com/cardapio.json');
    if (options.method === 'PUT') return new Response('', { status: 412 });
    return new Response(JSON.stringify(source()), { headers: { etag: '"test-etag"' } });
  };
  try {
    await prepare(dir);
    await assert.rejects(apply(dir), /HTTP 412/);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].options.headers['If-Match'], '"test-etag"');
    assert.deepEqual(JSON.parse(calls[1].options.body), transform(source()).result);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.FIREBASE_ACCESS_TOKEN;
    else process.env.FIREBASE_ACCESS_TOKEN = originalToken;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
