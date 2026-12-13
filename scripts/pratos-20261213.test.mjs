import test from 'node:test';
import assert from 'node:assert/strict';
import { transform, additions } from './pratos-20261213.mjs';

test('adds only the requested dishes and supports reruns', () => {
  const source = [null, { id: 49, nome: 'Lambe-Lambe', preco: 175, categoria: 'massas_risotos', setor: 'cozinha' }];
  const before = structuredClone(source);
  const plan = transform(source);
  assert.equal(plan.count, 2);
  assert.deepEqual(source, before);
  assert.deepEqual(plan.result.slice(0, source.length), before);
  assert.deepEqual(plan.result.slice(source.length), additions);
  assert.equal(transform(plan.result).count, 0);
});
test('supports object menus and rejects duplicate identities and changed prices', () => {
  const source = { old: { id: 49, nome: 'Lambe-Lambe', preco: 175 } };
  assert.deepEqual(transform(source).result.old, source.old);
  assert.equal(Object.keys(transform(source).result).length, 3);
  assert.throws(() => transform([{ id: 9345, nome: 'Outro prato' }]));
  assert.throws(() => transform([{ id: 1, nome: 'Carapau' }]));
  assert.throws(() => transform([{ ...additions[0], preco: 50 }]));
});
