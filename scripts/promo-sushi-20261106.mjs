import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Promoção encerrada por Giovani em 26/12/2026. Falha antes de qualquer acesso.
export function transform() {
  throw new Error('Promoção de sushi encerrada. Nenhuma leitura ou gravação permitida por este script.');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) transform();
