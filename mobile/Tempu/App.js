import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, SafeAreaView, StatusBar, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { useFonts, BricolageGrotesque_700Bold, BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { JetBrainsMono_500Medium, JetBrainsMono_600SemiBold, JetBrainsMono_700Bold } from '@expo-google-fonts/jetbrains-mono';
import NavDrawer from './components/NavDrawer';
import { MenuIcon, BellIcon } from './components/Icons';
import { userApi } from './api/user.api';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import ErrorBoundary from './components/ErrorBoundary';
import DriverShell from './screens/driver/DriverShell';
import ContactSupportScreen from './screens/ContactSupportScreen';
import DriverPendingScreen from './screens/DriverPendingScreen';
import DriverVehicleScreen from './screens/DriverVehicleScreen';
import HomeScreen from './screens/home';
import InboxScreen from './screens/InboxScreen';
import LoginScreen from './screens/LoginScreen';
import ForgotPasswordScreen from './screens/ForgotPasswordScreen';
import OtpScreen from './screens/OtpScreen';
import ProfileScreen from './screens/ProfileScreen';
import RegisterScreen from './screens/RegisterScreen';
import SubscriptionScreen from './screens/SubscriptionScreen';
import SupportScreen from './screens/SupportScreen';
import TripsScreen from './screens/TripsScreen';
import { colors, isDark } from './theme/colors';
import { STATUS_TOP_PAD } from './theme';
import useBackHandler, { BACK_DEPTH } from './utils/useBackHandler';
import { fonts } from './theme/type';

// Light cream theme, so the status bar needs dark icons.
const STATUS_BAR_STYLE = 'dark-content';

// Titles shown in the top bar next to the hamburger, per active nav tab.
const TAB_TITLES = {
  home: 'Home',
  trips: 'Trips',
  subscribe: 'Subscribe',
  inbox: 'Inbox',
  support: 'Support',
  account: 'Account',
};

// authScreen values (signed out): 'login' | 'register' | 'otp' | 'forgot' | 'contact'
// Like inDrive: everyone signs in as a passenger; "Driver mode" in the menu
// starts driver registration for people who aren't drivers yet.
function AppShell() {
  const { user, loading } = useAuth();
  const [authScreen, setAuthScreen] = useState('login');
  const [forgotPhone, setForgotPhone] = useState(''); // carried from Login
  const [pendingPhone, setPendingPhone] = useState('');
  const [tab, setTab] = useState('home');
  const [subInitialTab, setSubInitialTab] = useState('active'); // which subscription tab to open on
  const [accountModal, setAccountModal] = useState(null); // e.g. 'add-address' when Home's "Add new place" sends us to Account
  const [menuOpen, setMenuOpen] = useState(false);
  const [homeStep, setHomeStep] = useState('home');
  const [overlay, setOverlay] = useState(null);
  const [mode, setModeState] = useState('passenger'); // 'passenger' | 'driver'
  // null = not loaded yet, 'none' = not a driver, else the driver profile
  // status: 'pending' | 'approved' | 'rejected' | 'suspended'.
  const [driverStatus, setDriverStatus] = useState(null);

  // Restore last-used mode across restarts
  useEffect(() => {
    AsyncStorage.getItem('shakti_mode').then((m) => {
      if (m === 'driver') setModeState('driver');
    }).catch(() => {});
  }, []);

  // The /users/profile payload doesn't always embed the driver profile, so
  // fetch the driver record directly to know if the user may enter driver mode.
  const loadDriverStatus = useCallback(async () => {
    try {
      const res = await userApi.getMyDriverProfile();
      const dp = res.data?.driver || res.data;
      const st = dp?.status || 'none';
      setDriverStatus(st);
      return st;
    } catch {
      setDriverStatus('none'); // 404 = no driver profile yet
      return 'none';
    }
  }, []);

  useEffect(() => {
    if (!user) { setDriverStatus(null); return; }
    loadDriverStatus();
  }, [user?._id, loadDriverStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  const setMode = (m) => {
    setModeState(m);
    AsyncStorage.setItem('shakti_mode', m).catch(() => {});
  };

  // Only let a user enter driver mode if their driver profile is approved.
  // Trust either the embedded profile or the directly-fetched driver record.
  const approvedDriver =
    user?.driverProfile?.status === 'approved' || driverStatus === 'approved';
  const effectiveMode = mode === 'driver' && approvedDriver ? 'driver' : 'passenger';

  // Do NOT force approved drivers into driver mode on login. The last-used mode
  // is persisted (AsyncStorage via setMode) and restored on mount above, so a
  // driver who switched to passenger mode and logged out reopens in passenger
  // mode. Drivers switch to driver mode manually from the Account screen.

  // Whenever the session ends (sign-out anywhere, or a dead refresh token),
  // land on the login screen with nothing left open.
  useEffect(() => {
    if (!user) {
      setOverlay(null);
      if (!['login', 'register', 'otp', 'forgot', 'contact'].includes(authScreen)) setAuthScreen('login');
    }
  }, [user, authScreen]);

  // Reset to home tab on login. Keyed on the user's id, not the object:
  // refreshUser() (e.g. after saving a place) hands back a new object for the
  // same person and must not yank them off the screen they're on.
  useEffect(() => {
    if (user) setTab('home');
  }, [user?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Driver mode" from the menu or Account, inDrive style: approved drivers
  // switch straight over; everyone else registers or sees where their
  // application stands. Status is re-read so a fresh approval works at once.
  const openDriverMode = useCallback(async () => {
    const st = await loadDriverStatus();
    if (st === 'approved') { setMode('driver'); return; }
    setOverlay(st === 'none' ? 'become-driver' : 'driver-status');
  }, [loadDriverStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android hardware back. Walk back through our own screens instead of letting
  // the OS drop the user straight out of the app; only a second press on a root
  // screen actually exits. Deeper screens (HomeScreen's sheets, DriverShell,
  // Support threads) register their own handlers and get first refusal.
  const lastExitPress = useRef(0);
  const confirmExit = () => {
    if (Platform.OS === 'web') return false; // let the browser leave; no toast to explain a double press
    const now = Date.now();
    if (now - lastExitPress.current < 2000) return false; // second press → exit
    lastExitPress.current = now;
    if (Platform.OS === 'android') ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
    return true;
  };

  useBackHandler(() => {
    if (!user) {
      if (authScreen === 'otp') { setAuthScreen('register'); return true; }
      if (authScreen !== 'login') { setAuthScreen('login'); return true; }
      return confirmExit();
    }
    if (effectiveMode === 'driver') return confirmExit(); // DriverShell handled its own first
    if (menuOpen) { setMenuOpen(false); return true; }
    if (overlay) { setOverlay(null); return true; }
    if (tab !== 'home') { setTab('home'); return true; }
    return confirmExit();
  }, { depth: BACK_DEPTH.app });

  if (loading) {
    return (
      <SafeAreaView style={styles.splash}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  // Not authenticated
  if (!user) {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle={STATUS_BAR_STYLE} backgroundColor={colors.background} />

        {authScreen === 'login' && (
          <LoginScreen
            onGoToRegister={() => setAuthScreen('register')}
            onContact={() => setAuthScreen('contact')}
            onForgot={(phone) => { setForgotPhone(phone || ''); setAuthScreen('forgot'); }}
          />
        )}

        {authScreen === 'forgot' && (
          <ForgotPasswordScreen
            initialPhone={forgotPhone}
            onBack={() => setAuthScreen('login')}
            onDone={() => setAuthScreen('login')}
          />
        )}

        {authScreen === 'contact' && (
          <ContactSupportScreen onBack={() => setAuthScreen('login')} />
        )}

        {authScreen === 'register' && (
          <RegisterScreen
            onBack={() => setAuthScreen('login')}
            onGoToLogin={() => setAuthScreen('login')}
            onRegistered={(phone) => {
              setPendingPhone(phone);
              setAuthScreen('otp');
            }}
          />
        )}

        {authScreen === 'otp' && (
          <OtpScreen
            phone={pendingPhone}
            onSuccess={() => {
              // AuthContext sets the user, which re-renders into the passenger app.
            }}
            onBack={() => setAuthScreen('register')}
          />
        )}
      </SafeAreaView>
    );
  }

  const signOut = async () => {
    setOverlay(null);
    setTab('home');
    setAuthScreen('login');
    // Keep the last-used mode (driver/passenger) so re-login reopens in it.
  };

  // Driver mode
  if (effectiveMode === 'driver') {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle={STATUS_BAR_STYLE} backgroundColor={colors.background} />
        <DriverShell
          initialOnline={user?.driverProfile?.isOnline ?? false}
          onSwitchToPassenger={() => setMode('passenger')}
          onSignOut={signOut}
        />
      </SafeAreaView>
    );
  }

  // Passenger app
  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle={STATUS_BAR_STYLE} backgroundColor={colors.background} />

      {overlay === 'subscription' && (
        <SubscriptionScreen onBack={() => setOverlay(null)} />
      )}

      {/* Become a driver: the vehicle and licence form, then the review screen. */}
      {overlay === 'become-driver' && (
        <DriverVehicleScreen
          onBack={() => setOverlay(null)}
          onSuccess={async () => { await loadDriverStatus(); setOverlay('driver-status'); }}
        />
      )}
      {overlay === 'driver-status' && (
        <DriverPendingScreen
          status={driverStatus || 'pending'}
          onBack={() => setOverlay(null)}
          onContact={() => { setOverlay(null); setTab('support'); }}
        />
      )}

      {!overlay && (
        <View style={styles.body}>
          {/* Search, map-pick and options bring their own back button; the bar
              above them read "Home" and doubled the way back. */}
          {!(tab === 'home' && ['search', 'map-pick', 'options'].includes(homeStep)) && (
          <View style={styles.topbar}>
            <Pressable
              style={styles.menuBtn}
              onPress={() => setMenuOpen(true)}
              hitSlop={8}
            >
              <MenuIcon size={26} color={colors.text} />
            </Pressable>
            <Text style={styles.topbarTitle}>{TAB_TITLES[tab] || ''}</Text>
            <Pressable
              style={styles.menuBtn}
              onPress={() => setTab('inbox')}
              hitSlop={8}
            >
              <BellIcon size={24} color={colors.text} />
            </Pressable>
          </View>
          )}
          <View style={styles.content}>
            {tab === 'home' && (
              <HomeScreen
                onStepChange={setHomeStep}
                onOpenSubscription={() => { setSubInitialTab('browse'); setTab('subscribe'); }}
                onAddPlace={() => { setAccountModal('add-address'); setTab('account'); }}
              />
            )}
            {tab === 'trips' && <TripsScreen />}
            {tab === 'subscribe' && <SubscriptionScreen onBack={() => setTab('home')} initialTab={subInitialTab} hideHeader />}
            {tab === 'inbox' && <InboxScreen underAppBar />}
            {tab === 'support' && <SupportScreen role="passenger" underAppBar onBack={() => setTab('home')} />}
            {tab === 'account' && (
              <ProfileScreen
                hideTitle
                onBack={() => setTab('home')}
                initialModal={accountModal}
                onInitialModalShown={() => setAccountModal(null)}
                onSignOut={signOut}
                onOpenSubscription={() => { setSubInitialTab('active'); setTab('subscribe'); }}
                driverStatus={driverStatus}
                onSwitchToDriver={openDriverMode}
              />
            )}
          </View>
          <NavDrawer
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            active={tab}
            onChange={(t) => { if (t === 'subscribe') setSubInitialTab('active'); setTab(t); }}
            driverStatus={driverStatus}
            onSwitchToDriver={openDriverMode}
            switchLocked={homeStep === 'active'}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    JetBrainsMono_500Medium,
    JetBrainsMono_600SemiBold,
    JetBrainsMono_700Bold,
  });

  if (!fontsLoaded) {
    return (
      <SafeAreaView style={styles.splash}>
        <StatusBar barStyle={STATUS_BAR_STYLE} backgroundColor={colors.background} />
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <AppShell />
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  splash: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  content: { flex: 1 },
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: STATUS_TOP_PAD + 6,
    paddingBottom: 8,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  menuBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topbarTitle: { flex: 1, fontSize: 19, fontFamily: fonts.displayBold, color: colors.text, letterSpacing: -0.2 },
});
