import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const additions = [
  [9337, 'Black 600ml', 15, 'cervejas'],
  [9338, 'Itaipava 600ml', 15, 'cervejas'],
  [9339, 'Petra 600ml', 12, 'cervejas'],
  [9340, 'Petra Long Neck', 9, 'cervejas'],
  [9341, 'Black Zero', 11, 'cervejas'],
  [9342, 'Energético Lata', 12, 'aguas_refrigerantes'],
  [9343, 'Cachaça', 8, 'destilados'],
  [9344, 'Balde Petra 5und.', 60, 'cervejas']
].map(([id, nome, preco, categoria]) => ({ id, nome, preco, categoria, setor: 'bar', ativo: true, favorito: false, servePara2: false }));

export function transform(source) {
  if (!source || typeof source !== 'object') throw new Error('Cardápio inválido.');
  const result = structuredClone(source);
  const entries = Object.values(result).filter(Boolean);
  const ids = entries.map(item => String(item.id));
  if (new Set(ids).size !== ids.length) throw new Error('IDs duplicados.');
  let count = 0;
  for (const item of additions) {
    const existing = entries.find(value => String(value.id) === String(item.id));
    const sameName = entries.filter(value => String(value.nome).trim().toLocaleLowerCase('pt-BR') === item.nome.toLocaleLowerCase('pt-BR'));
    if (existing) {
      if (!isDeepStrictEqual(existing, item) || sameName.length !== 1) throw new Error(`Conflito no cadastro ${item.id}.`);
      continue;
    }
    if (sameName.length) throw new Error(`Nome já cadastrado: ${item.nome}.`);
    if (Array.isArray(result)) result.push(item);
    else {
      const key = `bebida_20261211_${item.id}`;
      if (Object.hasOwn(result, key)) throw new Error('Chave já ocupada.');
      result[key] = item;
    }
    entries.push(item);
    count++;
  }
  return { result, count };
}

const menuUrl = 'https://joaocaicaratradicao-default-rtdb.firebaseio.com/cardapio.json';
async function request(options = {}) {
  const token = process.env.FIREBASE_ACCESS_TOKEN;
  if (!token) throw new Error('Credencial ausente.');
  const response = await fetch(menuUrl, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...options.headers },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error(`Firebase HTTP ${response.status}.`);
  return response;
}

async function main() {
  const [mode, directory] = process.argv.slice(2);
  if (!directory || !['prepare', 'apply'].includes(mode)) throw new Error('Uso: prepare|apply diretório');
  if (mode === 'prepare') {
    const response = await request({ headers: { 'X-Firebase-ETag': 'true' } });
    const before = await response.json();
    const etag = response.headers.get('etag');
    if (!etag) throw new Error('ETag ausente.');
    const plan = transform(before);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before));
    fs.writeFileSync(path.join(directory, 'after.json'), JSON.stringify(plan.result));
    fs.writeFileSync(path.join(directory, 'plan.json'), JSON.stringify({ etag, count: plan.count }));
    console.log(`Inclusões validadas: ${plan.count}.`);
    return;
  }
  const before = JSON.parse(fs.readFileSync(path.join(directory, 'before.json'), 'utf8'));
  const after = JSON.parse(fs.readFileSync(path.join(directory, 'after.json'), 'utf8'));
  const plan = JSON.parse(fs.readFileSync(path.join(directory, 'plan.json'), 'utf8'));
  const expected = transform(before);
  if (!plan.etag || plan.count !== expected.count || !isDeepStrictEqual(after, expected.result)) throw new Error('Plano inválido.');
  if (plan.count) await request({ method: 'PUT', headers: { 'If-Match': plan.etag, 'Content-Type': 'application/json' }, body: JSON.stringify(after) });
  const saved = await (await request()).json();
  if (transform(saved).count) throw new Error('Verificação das oito bebidas falhou.');
  for (const [key, item] of Object.entries(before)) {
    if (!isDeepStrictEqual(item, saved[key])) throw new Error(`Registro anterior divergente: ${key}.`);
  }
  console.log('Oito bebidas conferidas e registros anteriores preservados.');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
