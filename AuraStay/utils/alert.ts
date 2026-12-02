import { Alert, AlertButton, Platform } from 'react-native';

/**
 * Alert.alert() that also works in the browser.
 *
 * react-native-web ships Alert.alert as an empty function, so on web every
 * validation message, success message and error was silently dropped. There
 * we fall back to window.confirm (cancel + action) or window.alert, then run
 * the chosen button's onPress.
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]) {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }

  const text = message ? `${title}\n\n${message}` : title;
  const cancel = buttons?.find((b) => b.style === 'cancel');
  const action = buttons?.find((b) => b !== cancel);

  if (cancel && action) {
    (window.confirm(text) ? action : cancel).onPress?.();
  } else {
    window.alert(text);
    action?.onPress?.();
  }
}
