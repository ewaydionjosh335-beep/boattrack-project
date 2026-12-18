import { api } from '/js/api.js';
import { auth, roleHome } from '/js/auth.js';
import { ui } from '/js/ui.js';

const session = await auth.requireAuth();
if (!session) throw new Error('Unauthorized');

const passwordToggles = [
  ['currentPass', 'toggleCurrentPassBtn'],
  ['newPass', 'toggleNewPassBtn'],
  ['confirmPass', 'toggleConfirmPassBtn']
].map(([inputId, btnId]) =>
  ui.setupPasswordToggle(document.getElementById(inputId), document.getElementById(btnId))
);

const form = document.getElementById('changePasswordForm');
const submitBtn = document.getElementById('updatePasswordBtn');
const signOutBtn = document.getElementById('signOutBtn');

form.onsubmit = async (e) => {
  e.preventDefault();
  if (submitBtn.disabled) return;

  const currentPass = document.getElementById('currentPass').value;
  const newPass = document.getElementById('newPass').value;
  const confirmPass = document.getElementById('confirmPass').value;

  if (!currentPass || !newPass) {
    ui.showToast('Current and new password are required.', 'error');
    return;
  }
  if (newPass !== confirmPass) {
    ui.showToast('New passwords do not match.', 'error');
    document.getElementById('confirmPass').focus();
    return;
  }
  if (newPass.length < 8 || !/[a-zA-Z]/.test(newPass) || !/[0-9]/.test(newPass)) {
    ui.showToast('Password must be at least 8 characters and contain both letters and numbers.', 'error');
    document.getElementById('newPass').focus();
    return;
  }

  submitBtn.disabled = true;
  submitBtn.classList.add('is-loading');
  if (signOutBtn) signOutBtn.disabled = true;

  try {
    await api.users.changePassword(currentPass, newPass);
    form.reset();
    passwordToggles.forEach(t => t?.reset());
    ui.showToast('Password updated successfully!', 'success');

    setTimeout(() => {
      window.location.href = roleHome(session.role);
    }, 800);
  } catch (err) {
    ui.showToast(err?.message || 'Failed to update password.', 'error');
    submitBtn.disabled = false;
    submitBtn.classList.remove('is-loading');
    if (signOutBtn) signOutBtn.disabled = false;
  }
};

if (signOutBtn) {
  signOutBtn.onclick = async () => {
    if (signOutBtn.disabled) return;
    signOutBtn.disabled = true;
    try {
      await api.auth.logout();
      window.location.href = '/login.html';
    } catch (err) {
      signOutBtn.disabled = false;
      ui.showToast(err?.message || 'Sign out failed. Please try again.', 'error');
    }
  };
}
