import { router } from 'expo-router';
import { GUEST_DISABLED } from '../firebase/firebase';
import { showAlert } from './alert';

/**
 * Reports a failed Firestore write.
 *
 * When anonymous guest sessions are turned off in the Firebase console there
 * is nothing the guest can do about it, so offer them a sign-in instead of
 * showing a raw error. `redirect` is where login should return them to.
 */
export function reportWriteError(e: any, fallbackMessage: string, redirect: string) {
  if (e?.code === GUEST_DISABLED) {
    console.log('Guest session unavailable:', e?.message);
    showAlert(
      'Sign in to continue',
      'Guest access is turned off for this hotel, so we need an account to attach this to.',
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Sign In',
          onPress: () => router.push({ pathname: '/login', params: { redirect } } as any),
        },
      ]
    );
    return;
  }

  console.error(fallbackMessage, e);
  showAlert('Error', e?.message ? `${fallbackMessage} (${e.message})` : fallbackMessage);
}
