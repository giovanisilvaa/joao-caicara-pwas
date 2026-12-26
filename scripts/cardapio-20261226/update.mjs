import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const changes = JSON.parse(fs.readFileSync(new URL('./changes.json', import.meta.url), 'utf8'));
export const addition = {
  id: 9353, nome: 'Arroz com Brócolis', preco: 25,
  categoria: 'acompanhamentos', setor: 'cozinha', ativo: true,
  favorito: false, servePara2: false
};
const normalize = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Only the approved prices and the new accompaniment may change.
export function transform(source) {
  if (!source || typeof source !== 'object') throw new Error('Cardápio inválido.');
  const result = structuredClone(source);
  const items = Object.values(result).filter(item => item != null);
  if (items.some(item => !item || typeof item !== 'object' || !Number.isInteger(Number(item.id)))) throw new Error('Registro inválido.');
  if (new Set(items.map(item => String(item.id))).size !== items.length) throw new Error('IDs duplicados.');
  let prices = 0;
  for (const change of changes) {
    const item = items.find(item => String(item.id) === String(change.id));
    if (!item || ['nome', 'categoria', 'setor', 'ativo'].some(key => item[key] !== change[key])) throw new Error(`Identidade divergente: ${change.id}.`);
    if (typeof item.preco !== 'number' || ![change.anterior, change.novo].includes(item.preco)) throw new Error(`Preço inesperado: ${change.id}.`);
    if (item.preco !== change.novo) { item.preco = change.novo; prices++; }
  }
  const existing = items.find(item => Number(item.id) === addition.id);
  const broccoli = items.filter(item => /\barroz\b/.test(normalize(item.nome)) && /\bbrocolis\b/.test(normalize(item.nome)));
  let added = 0;
  if (existing) {
    if (!isDeepStrictEqual(existing, addition) || broccoli.length !== 1) throw new Error('Conflito no arroz com brócolis.');
  } else {
    if (broccoli.length) throw new Error('Arroz com brócolis já cadastrado com outro ID.');
    if (Array.isArray(result)) result.push(structuredClone(addition));
    else {
      const key = 'acompanhamento_20261226_9353';
      if (Object.hasOwn(result, key)) throw new Error('Chave de inclusão ocupada.');
      result[key] = structuredClone(addition);
    }
    added = 1;
  }
  return { result, prices, added };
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
  if (!response.ok) throw new Error(`Firebase HTTP ${response.status}; sem repetição de escrita.`);
  return response;
}

export async function prepare(directory) {
  const response = await request({ headers: { 'X-Firebase-ETag': 'true' } });
  const before = await response.json();
  const etag = response.headers.get('etag');
  if (!etag) throw new Error('ETag ausente.');
  const plan = transform(before);
  fs.mkdirSync(directory, { recursive: true });
  for (const [file, value] of Object.entries({
    'before.json': before, 'after.json': plan.result,
    'plan.json': { etag, prices: plan.prices, added: plan.added }
  })) fs.writeFileSync(path.join(directory, file), JSON.stringify(value));
  console.log(`Plano validado: ${plan.prices} preços e ${plan.added} inclusão.`);
}

export async function apply(directory) {
  const read = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
  const before = read('before.json'), after = read('after.json'), plan = read('plan.json');
  const expected = transform(before);
  if (!plan.etag || plan.prices !== expected.prices || plan.added !== expected.added || !isDeepStrictEqual(after, expected.result)) throw new Error('Plano inválido.');
  if (plan.prices || plan.added) await request({
    method: 'PUT', headers: { 'If-Match': plan.etag, 'Content-Type': 'application/json' },
    body: JSON.stringify(after)
  });
  const saved = await (await request()).json();
  if (!isDeepStrictEqual(saved, after)) throw new Error('Leitura posterior divergente; investigar sem repetir a escrita.');
  console.log(`VERIFICADO: ${changes.length} preços corretos, arroz com brócolis cadastrado e demais campos preservados.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, directory] = process.argv.slice(2);
  if (!directory || !['prepare', 'apply'].includes(mode)) throw new Error('Uso: prepare|apply diretório');
  await (mode === 'prepare' ? prepare(directory) : apply(directory));
}
