import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = name => fs.readFileSync(`client/public/pdv/${name}`, 'utf8');
function production() {
  const events = new EventTarget();
  const elements = new Map();
  const classes = new Set();
  const timers = new Map();
  let nextTimer = 0;
  const element = () => ({ className: '', classList: { add() {}, remove() {} }, style: {}, append() {}, setAttribute() {} });
  const document = {
    readyState: 'loading', addEventListener() {}, querySelector() { return null; },
    getElementById(id) { return elements.get(id); },
    createElement: element,
    head: { appendChild(el) { elements.set(el.id, el); } },
    body: { classList: { add: key => classes.add(key), remove: key => classes.delete(key) }, appendChild(el) { elements.set(el.id, el); } }
  };
  const window = {
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    print() { events.dispatchEvent(new Event('beforeprint')); }
  };
  vm.runInNewContext(source('pdv-production.js'), { window, document, console, setTimeout(fn) { const id = ++nextTimer; timers.set(id, fn); return id; }, clearTimeout(id) { timers.delete(id); } });
  return { window, events, classes, elements, timers };
}
const docs = [
  { numeroMesa: 12, setor: 'bar', itens: [{ nome: 'Petra', qtd: 1 }] },
  { numeroMesa: 12, setor: 'cozinha', itens: [{ nome: 'Peixe', qtd: 1 }] }
];
test('keeps the batch available until afterprint, then cleans up', async () => {
  const context = production();
  let done = false;
  const printing = context.window.PdvProducao.imprimirLote(docs, true).then(() => { done = true; });
  await Promise.resolve();
  assert.equal(done, false);
  assert(context.classes.has('print-mode-producao-lote'));
  assert.match(context.elements.get('cupom-producao-lote').innerHTML, /Petra/);
  context.events.dispatchEvent(new Event('afterprint'));
  await printing;
  assert.equal(done, true);
  assert.equal(context.classes.size, 0);
  assert.equal(context.elements.get('cupom-producao-lote').innerHTML, '');
  assert.equal(context.timers.size, 0);
});
test('rejects ignored native print calls instead of claiming success', async () => {
  const context = production();
  context.window.print = () => {};
  const printing = context.window.PdvProducao.imprimirLote(docs, true);
  for (const expire of context.timers.values()) expire();
  await assert.rejects(printing, error => error.codigo === 'impressao_bloqueada');
  assert.equal(context.classes.size, 0);
});
test('waits for asynchronous batch completion before updating orders', async () => {
  const updates = [];
  const document = { readyState: 'loading', visibilityState: 'visible', addEventListener() {}, getElementById() { return null; } };
  let finish;
  const window = { PdvProducao: { imprimirLote: () => new Promise(resolve => { finish = resolve; }) } };
  const db = { ref() { return { transaction(fn, complete) { fn(null); complete(null, true); }, update(data) { updates.push(data); return Promise.resolve(); } }; } };
  vm.runInNewContext(source('pdv-auto-production-print.js'), { window, document, db, console, setTimeout() { return 1; }, clearTimeout() {} });
  window.PdvImpressaoAutomatica.enfileirar('pedido-teste', { origem: 'garcom', mesa: 12, itens: docs[0].itens });
  const processing = window.PdvImpressaoAutomatica.processarFila();
  for (let i = 0; i < 8 && !finish; i++) await Promise.resolve();
  assert.equal(updates.length, 0);
  assert.equal(typeof finish, 'function');
  finish();
  await processing;
  assert.equal(updates[0]['pedidosProducao/pedido-teste/status'], 'impresso');
});
