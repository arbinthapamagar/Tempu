import { registerRootComponent } from 'expo';

import App from './App';
// Registers the background trip-watch task at startup (Android may run it
// headless while the driver is in Google Maps).
import './tasks/tripWatchTask';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
