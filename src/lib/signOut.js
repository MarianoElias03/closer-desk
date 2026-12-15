// Sign out of this device, then on to the sign-in page (a full load, so nothing of the account stays on screen)
export async function signOut() {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  location.href = '/login';
}
