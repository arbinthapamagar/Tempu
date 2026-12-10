// Alert.alert is a no-op in react-native-web; use the browser dialog there.
import { Alert, Platform } from 'react-native';

export function notify(title, message) {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}
