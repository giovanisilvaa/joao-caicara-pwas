import test from 'node:test';
import assert from 'node:assert/strict';
import { transform, additions } from './bebidas-20261211.mjs';

test('adds seven items, preserves existing records and supports reruns', () => {
  const source = [null, { id: 1, nome: 'Original', preco: 22, ativo: true }];
  const original = structuredClone(source);
  const plan = transform(source);
  assert.deepEqual(source, original);
  assert.deepEqual(plan.result.slice(0, source.length), source);
  assert.deepEqual(plan.result.slice(source.length), additions);
  assert.equal(plan.count, 7);
  assert.equal(transform(plan.result).count, 0);
});
test('supports object-shaped menus and rejects identity conflicts', () => {
  const source = { old: { id: 1, nome: 'Original' } };
  assert.deepEqual(transform(source).result.old, source.old);
  assert.equal(Object.keys(transform(source).result).length, 8);
  assert.throws(() => transform([{ id: 9337, nome: 'Outra cerveja' }]));
  assert.throws(() => transform([{ id: 1, nome: 'Black 600ml' }]));
  assert.throws(() => transform([{ id: 1 }, { id: 1 }]));
  assert.throws(() => transform([{ ...additions[0], preco: 16 }]));
});
