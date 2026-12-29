import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../client/public/pdv/management-hub-v1.js', import.meta.url), 'utf8');
const functions = source.slice(source.indexOf('  async function autenticarAdministrador('), source.indexOf('  async function executarAcaoSessao('));
const admin = () => ({ email: 'adm@acesso.joaocaicara.app', isAnonymous: false, uid: 'test-admin' });

function fixture({ currentUser = null, reject, pending = false, returnedUser } = {}) {
  const calls = { login: 0, reauth: 0, profile: 0, status: 0 };
  const elements = new Map([
    ['pdv-sessao-operacional-msg', { textContent: '' }],
    ['pdv-sessao-operacional-senha', { value: 'test-password', focus() {} }],
    ['pdv-sessao-operacional-desbloquear', { disabled: false, textContent: 'Desbloquear' }],
    ['pdv-sessao-operacional-acao', { hidden: true }],
    ['pdv-sessao-operacional-overlay', { style: { display: 'flex' } }],
    ['usuario-logado-pdv', { textContent: 'Acesso livre' }]
  ]);
  const complete = async () => {
    if (pending) return new Promise(() => {});
    if (reject) throw { code: reject };
    const user = returnedUser || admin();
    firebaseAuth.currentUser = user;
    return { user };
  };
  const firebaseAuth = {
    currentUser,
    signInWithEmailAndPassword(email, password) {
      assert.equal(email, 'adm@acesso.joaocaicara.app');
      assert.equal(password, 'test-password');
      calls.login++;
      return complete();
    }
  };
  if (currentUser) currentUser.reauthenticateWithCredential = () => { calls.reauth++; return complete(); };
  const auth = () => firebaseAuth;
  auth.EmailAuthProvider = { credential: (email, password) => ({ email, password }) };
  let nextId = 0;
  const timers = new Map();
  const context = vm.createContext({
    window: { firebase: { auth }, PdvAcesso: { aplicarPerfilAutenticado() { calls.profile++; } } },
    document: { getElementById: id => elements.get(id) },
    console: { warn() {} },
    setTimeout: (fn, delay) => { const id = ++nextId; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => timers.delete(id),
    refletirStatusConexaoPdv: () => calls.status++
  });
  vm.runInContext(`
    const ADMIN_EMAIL = 'adm@acesso.joaocaicara.app';
    const DESBLOQUEIO_MS = 60000;
    let desbloqueadoAte = 0, timerDesbloqueio = null, autenticandoSessao = false;
    function limparDesbloqueio() {
      desbloqueadoAte = 0;
      document.getElementById('pdv-sessao-operacional-acao').hidden = true;
      document.getElementById('pdv-sessao-operacional-senha').value = '';
    }
    ${functions}
    globalThis.run = reautenticar;
  `, context);
  return { context, calls, elements, timers };
}

test('without an authenticated user, validates the password through a real Firebase sign-in path', async () => {
  const f = fixture();
  await f.context.run();
  assert.equal(f.calls.login, 1);
  assert.equal(f.calls.reauth, 0);
  assert.equal(f.calls.profile, 1);
  assert.equal(f.elements.get('usuario-logado-pdv').textContent, 'Administrador');
  assert.equal(f.elements.get('pdv-sessao-operacional-acao').hidden, false);
});

test('an anonymous session also requires password sign-in; an existing admin requires reauthentication', async () => {
  for (const [user, login, reauth] of [[{ isAnonymous: true }, 1, 0], [admin(), 0, 1]]) {
    const f = fixture({ currentUser: user });
    await f.context.run();
    assert.equal(f.calls.login, login);
    assert.equal(f.calls.reauth, reauth);
    assert.equal(f.calls.profile, 1);
  }
});

test('invalid password or an unexpected returned account never unlocks or grants a profile', async () => {
  for (const options of [{ reject: 'auth/invalid-credential' }, { returnedUser: { email: 'other@example.test', isAnonymous: false } }]) {
    const f = fixture(options);
    await f.context.run();
    assert.equal(f.calls.profile, 0);
    assert.equal(f.elements.get('pdv-sessao-operacional-acao').hidden, true);
    assert.equal(f.elements.get('pdv-sessao-operacional-desbloquear').disabled, false);
  }
});

test('a stalled request expires, reenables the button, and repeated clicks do not start more requests', async () => {
  const f = fixture({ pending: true });
  const attempt = f.context.run();
  await f.context.run();
  assert.equal(f.calls.login, 1);
  assert.equal(f.elements.get('pdv-sessao-operacional-desbloquear').disabled, true);
  const timeout = [...f.timers.values()].find(timer => timer.delay === 20000);
  assert.ok(timeout);
  timeout.fn();
  await attempt;
  assert.equal(f.calls.profile, 0);
  assert.equal(f.elements.get('pdv-sessao-operacional-desbloquear').disabled, false);
  assert.match(f.elements.get('pdv-sessao-operacional-msg').textContent, /internet/);
});

test('closing the modal during authentication never reveals the session action afterward', async () => {
  const f = fixture();
  const attempt = f.context.run();
  f.elements.get('pdv-sessao-operacional-overlay').style.display = 'none';
  await attempt;
  assert.equal(f.elements.get('pdv-sessao-operacional-acao').hidden, true);
});
