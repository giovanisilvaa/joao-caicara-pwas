const EMAIL_ADMIN = 'adm@acesso.joaocaicara.app';
const APP_NAME = 'pdv-password-change';
const CONFIG = {
  apiKey: 'AIzaSyB7hHYHFZ3L-z-sPmgKbJI75eaWHlSGI3A',
  authDomain: 'joaocaicaratradicao.firebaseapp.com',
  projectId: 'joaocaicaratradicao'
};

function failure(code, changeStarted = false) {
  return Object.assign(new Error(code), { code, changeStarted });
}

export function validatePasswords(currentPassword, newPassword, confirmation) {
  if (typeof currentPassword !== 'string' || !currentPassword) throw failure('password/current-required');
  if (typeof newPassword !== 'string' || newPassword.trim().length < 12 || newPassword.length > 128) throw failure('password/length');
  if (newPassword !== confirmation) throw failure('password/mismatch');
  if (newPassword === currentPassword) throw failure('password/unchanged');
}

// Uses a separate in-memory Auth instance, never the PDV's current session.
export async function changePassword({ firebase, currentPassword, newPassword, confirmation, timeoutMs = 30000 }) {
  validatePasswords(currentPassword, newPassword, confirmation);
  if (!firebase?.auth || !firebase?.initializeApp) throw failure('auth/unavailable');
  let changeStarted = false;
  let expired = false;
  let timer;
  let isolatedAuth;
  const perform = async () => {
    try {
      const app = firebase.apps.find(app => app.name === APP_NAME) || firebase.initializeApp(CONFIG, APP_NAME);
      isolatedAuth = firebase.auth(app);
      await isolatedAuth.setPersistence(firebase.auth.Auth.Persistence.NONE);
      const credential = await isolatedAuth.signInWithEmailAndPassword(EMAIL_ADMIN, currentPassword);
      const user = credential?.user;
      if (!user || user.isAnonymous || String(user.email || '').toLowerCase() !== EMAIL_ADMIN || !user.uid) throw failure('auth/invalid-credential');
      if (expired) throw failure('auth/change-timeout');
      changeStarted = true;
      await user.updatePassword(newPassword);
      return { changed: true };
    } finally {
      if (isolatedAuth) {
        try { await isolatedAuth.signOut(); } catch (_) {}
      }
    }
  };
  try {
    return await Promise.race([
      perform(),
      new Promise((_, reject) => {
        timer = setTimeout(() => { expired = true; reject(failure('auth/change-timeout', changeStarted)); }, timeoutMs);
      })
    ]);
  } catch (error) {
    throw failure(String(error?.code || 'auth/error'), changeStarted);
  } finally {
    clearTimeout(timer);
  }
}

function messageFor(error) {
  const code = error.code;
  if (code === 'password/current-required') return 'Digite a senha atual.';
  if (code === 'password/length') return 'Escolha uma nova senha com 12 a 128 caracteres.';
  if (code === 'password/mismatch') return 'A nova senha e a confirmação precisam ser iguais.';
  if (code === 'password/unchanged') return 'Escolha uma senha diferente da atual.';
  if (/invalid-credential|wrong-password|invalid-login-credentials|user-not-found/.test(code)) return 'Não foi possível confirmar a senha atual. Confira e tente novamente.';
  if (code.includes('weak-password')) return 'A nova senha não atende aos requisitos. Use uma senha mais forte.';
  if (code.includes('too-many-requests')) return 'Muitas tentativas. Aguarde antes de tentar novamente.';
  if (error.changeStarted) return 'Não foi possível confirmar o resultado da troca. Teste a nova senha na entrada do caixa antes de fazer outra tentativa.';
  if (/timeout|network/.test(code)) return 'Não houve resposta. A troca não foi iniciada. Confira a internet e tente novamente.';
  if (code.includes('unavailable')) return 'O login não carregou. Confira a internet e abra esta página novamente.';
  return 'Não foi possível trocar a senha. Tente novamente mais tarde.';
}

export function mountPasswordForm(document, browserWindow) {
  const form = document.getElementById('trocar-senha');
  const current = document.getElementById('senha-atual');
  const next = document.getElementById('senha-nova');
  const confirmation = document.getElementById('senha-confirmacao');
  const button = document.getElementById('salvar-senha');
  const status = document.getElementById('resultado');
  const after = document.getElementById('apos-troca');
  let busy = false;
  let locked = false;
  document.getElementById('mostrar-senhas').addEventListener('change', event => {
    for (const input of [current, next, confirmation]) input.type = event.target.checked ? 'text' : 'password';
  });
  browserWindow.addEventListener('beforeunload', event => {
    if (!busy) return;
    event.preventDefault();
    event.returnValue = '';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || locked) return;
    busy = true;
    button.disabled = true;
    status.className = '';
    status.textContent = 'Validando a senha atual e salvando a nova…';
    try {
      await changePassword({ firebase: browserWindow.firebase, currentPassword: current.value, newPassword: next.value, confirmation: confirmation.value });
      locked = true;
      form.reset();
      form.hidden = true;
      status.className = 'sucesso';
      status.textContent = 'Senha alterada com sucesso. A partir de agora, use a nova senha para entrar no caixa.';
      after.hidden = false;
    } catch (error) {
      status.textContent = messageFor(error);
      if (error.changeStarted && !error.code.includes('weak-password')) {
        locked = true;
        form.reset();
        after.hidden = false;
      }
    } finally {
      busy = false;
      button.disabled = locked;
    }
  });
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') mountPasswordForm(document, window);
