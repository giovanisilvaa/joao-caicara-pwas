import test from 'node:test';
import assert from 'node:assert/strict';
import { changePassword, mountPasswordForm } from '../client/public/senha/trocar-senha.js';

const oldPassword = 'Current-test-password-123';
const newPassword = 'Replacement-test-password-456';
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
function fixture({ signInError, updateError, returnedEmail, signInPending, updatePending } = {}) {
  const calls = { update: [], signOut: 0, login: 0, persistence: [] };
  const defaultSession = { uid: 'existing-cashier-session' };
  const user = {
    uid: 'test-admin', email: returnedEmail || 'adm@acesso.joaocaicara.app', isAnonymous: false,
    async updatePassword(value) {
      calls.update.push(value);
      if (updateError) throw { code: updateError };
      if (updatePending) await updatePending.promise;
    }
  };
  const isolated = {
    async setPersistence(value) { calls.persistence.push(value); },
    async signInWithEmailAndPassword(email, password) {
      calls.login++;
      assert.equal(email, 'adm@acesso.joaocaicara.app');
      assert.equal(password, oldPassword);
      if (signInError) throw { code: signInError };
      if (signInPending) await signInPending.promise;
      return { user };
    },
    async signOut() { calls.signOut++; }
  };
  const apps = [{ name: '[DEFAULT]', currentUser: defaultSession }];
  function auth(app) {
    assert.equal(app?.name, 'pdv-password-change', 'never touches default Auth');
    return isolated;
  }
  auth.Auth = { Persistence: { NONE: 'none' } };
  const firebase = {
    apps, auth,
    initializeApp(_config, name) { assert.equal(name, 'pdv-password-change'); const app = { name }; apps.push(app); return app; }
  };
  return { calls, firebase, defaultSession, user };
}
const input = f => ({ firebase: f.firebase, currentPassword: oldPassword, newPassword, confirmation: newPassword });

test('validates current password and changes only the fixed administrative account using memory-only isolated Auth', async () => {
  const f = fixture();
  assert.deepEqual(await changePassword(input(f)), { changed: true });
  assert.equal(f.calls.login, 1);
  assert.deepEqual(f.calls.update, [newPassword]);
  assert.deepEqual(f.calls.persistence, ['none']);
  assert.equal(f.calls.signOut, 1);
  assert.equal(f.firebase.apps[0].currentUser, f.defaultSession);
});

test('accepts a six-character replacement after confirming the current password', async () => {
  const f = fixture();
  await changePassword({ ...input(f), newPassword: 'Ax7Bq2', confirmation: 'Ax7Bq2' });
  assert.deepEqual(f.calls.update, ['Ax7Bq2']);
});

test('mismatched, short or unchanged new passwords never authenticate or update anything', async () => {
  for (const patch of [{ confirmation: 'Different-value' }, { newPassword: 'short', confirmation: 'short' }, { newPassword: oldPassword, confirmation: oldPassword }, { currentPassword: '' }]) {
    const f = fixture();
    await assert.rejects(changePassword({ ...input(f), ...patch }));
    assert.equal(f.calls.login, 0);
    assert.deepEqual(f.calls.update, []);
  }
});

test('incorrect current password or a returned non-admin account never reaches password update', async () => {
  for (const options of [{ signInError: 'auth/invalid-credential' }, { returnedEmail: 'other@example.test' }]) {
    const f = fixture(options);
    await assert.rejects(changePassword(input(f)), error => error.code === 'auth/invalid-credential' && error.changeStarted === false);
    assert.deepEqual(f.calls.update, []);
    assert.equal(f.calls.signOut, 1);
  }
});

test('if authentication finishes after its deadline, the password is never changed afterward', async () => {
  const signInPending = deferred();
  const f = fixture({ signInPending });
  await assert.rejects(changePassword({ ...input(f), timeoutMs: 5 }), error => error.code === 'auth/change-timeout' && error.changeStarted === false);
  signInPending.resolve();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(f.calls.update, []);
  assert.equal(f.calls.signOut, 1);
});

test('timeout during the write is reported as an uncertain result rather than claiming unchanged credentials', async () => {
  const updatePending = deferred();
  const f = fixture({ updatePending });
  await assert.rejects(changePassword({ ...input(f), timeoutMs: 5 }), error => error.code === 'auth/change-timeout' && error.changeStarted === true);
  assert.equal(f.calls.update.length, 1);
  updatePending.resolve();
  await new Promise(r => setTimeout(r, 0));
});

function formFixture(firebase) {
  const ids = ['trocar-senha', 'senha-atual', 'senha-nova', 'senha-confirmacao', 'salvar-senha', 'resultado', 'apos-troca', 'mostrar-senhas'];
  const elements = Object.fromEntries(ids.map(id => [id, { value: '', hidden: false, disabled: false, handlers: {}, addEventListener(name, fn) { this.handlers[name] = fn; } }]));
  elements['senha-atual'].value = oldPassword;
  elements['senha-nova'].value = newPassword;
  elements['senha-confirmacao'].value = newPassword;
  elements['apos-troca'].hidden = true;
  elements['trocar-senha'].reset = () => { for (const id of ['senha-atual', 'senha-nova', 'senha-confirmacao']) elements[id].value = ''; };
  mountPasswordForm({ getElementById: id => elements[id] }, { firebase, addEventListener() {} });
  return elements;
}

test('the form ignores repeated submission, clears all passwords on success and leaves the PDV window alone', async () => {
  const pending = deferred();
  const f = fixture({ signInPending: pending });
  const e = formFixture(f.firebase);
  const submit = e['trocar-senha'].handlers.submit;
  const first = submit({ preventDefault() {} });
  await submit({ preventDefault() {} });
  pending.resolve();
  await first;
  assert.equal(f.calls.login, 1);
  assert.equal(f.calls.update.length, 1);
  assert.equal(e['trocar-senha'].hidden, true);
  assert.equal(e['senha-nova'].value, '');
  assert.match(e.resultado.textContent, /sucesso/);
});

test('the form does not repeat a password update whose outcome could not be confirmed', async () => {
  const f = fixture({ updateError: 'auth/network-request-failed' });
  const e = formFixture(f.firebase);
  const submit = e['trocar-senha'].handlers.submit;
  await submit({ preventDefault() {} });
  await submit({ preventDefault() {} });
  assert.equal(f.calls.update.length, 1);
  assert.equal(e['salvar-senha'].disabled, true);
  assert.match(e.resultado.textContent, /Teste a nova senha/);
});
