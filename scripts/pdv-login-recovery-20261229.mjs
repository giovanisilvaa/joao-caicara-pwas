import fs from 'node:fs';
import { publicEncrypt, constants, randomInt } from 'node:crypto';

const project = 'joaocaicaratradicao';
const email = 'adm@acesso.joaocaicara.app';
const expiresAt = 1798554202703;
if (Date.now() > expiresAt || !process.env.FIREBASE_ACCESS_TOKEN) throw new Error('Recuperação expirada ou credencial ausente.');
const publicKey = fs.readFileSync(new URL('./pdv-login-recovery-20261229.pub.pem', import.meta.url));
const bearer = process.env.FIREBASE_ACCESS_TOKEN;
async function request(url, body, authenticated = true) {
  const response = await fetch(url, { method: body ? 'POST' : 'GET', headers: {
    ...(authenticated ? { Authorization: 'Bearer ' + bearer } : {}), 'Content-Type': 'application/json'
  }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25000) });
  const data = await response.json();
  if (!response.ok) {
    const code = String(data?.error?.message || 'HTTP_' + response.status).split(':')[0].replace(/[^A-Z0-9_ ]/gi, '').slice(0,100);
    throw new Error('Serviço de autenticação: ' + response.status + ' ' + code);
  }
  return data;
}
const base = 'https://identitytoolkit.googleapis.com/v1/projects/' + project + '/accounts:';
const lookup = await request(base + 'lookup', { email: [email] });
if (lookup.users?.length !== 1 || lookup.users[0].email !== email || !lookup.users[0].localId) throw new Error('Identidade da conta não confirmada; nenhuma alteração.');
const account = lookup.users[0];
if (account.disabled) throw new Error('Conta desativada; interrompido antes de alterar senha.');
console.log('TARGET_CONFIRMED ' + JSON.stringify({ email, uid: account.localId, disabled: false }));
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const password = Array.from({ length: 14 }, () => alphabet[randomInt(alphabet.length)]).join('');
console.log('::add-mask::' + password);
const envelope = publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(JSON.stringify({ email, password, uid: account.localId, createdAt: Date.now() })));
// Only ciphertext leaves this runner; the private key is never sent to GitHub.
console.log('RECOVERY_ENVELOPE ' + envelope.toString('base64'));
await request(base + 'update', { localId: account.localId, password, returnSecureToken: true });
console.log('PASSWORD_UPDATED');
const signed = await request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=AIzaSyB7hHYHFZ3L-z-sPmgKbJI75eaWHlSGI3A', { email, password, returnSecureToken: true }, false);
if (signed.localId !== account.localId || signed.email !== email || !signed.idToken) throw new Error('Senha alterada, mas validação do login falhou.');
console.log('::add-mask::' + signed.idToken);
if (signed.refreshToken) console.log('::add-mask::' + signed.refreshToken);
const mesasUrl = 'https://joaocaicaratradicao-default-rtdb.firebaseio.com/mesas.json?shallow=true&auth=' + encodeURIComponent(signed.idToken);
const mesas = await request(mesasUrl, null, false);
console.log('VERIFIED_LOGIN_AND_DATABASE_READ ' + JSON.stringify({ uid: signed.localId, tables: Object.keys(mesas || {}).length }));
