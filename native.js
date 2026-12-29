import { PushNotifications } from '@capacitor/push-notifications';

const SOUND_OPTIONS = {
  default: { channelId: 'reminders_default', name: 'Default sound', sound: undefined },
  chime: { channelId: 'reminders_chime', name: 'Soft chime', sound: 'remind_chime' },
  bell: { channelId: 'reminders_bell', name: 'Classic bell', sound: 'remind_bell' },
  digital: { channelId: 'reminders_digital', name: 'Digital tone', sound: 'remind_digital' }
};

let token = localStorage.getItem('remind-native-fcm-token') || '';
let onToken = null;
let ready = false;\nlet tokenResolve = null;\nlet tokenReject = null;

function selectedSound() {
  const key = localStorage.getItem('remind-native-sound') || 'default';
  return SOUND_OPTIONS[key] ? key : 'default';
}

async function createChannels() {
  for (const option of Object.values(SOUND_OPTIONS)) {
    const channel = {
      id: option.channelId,
      name: 'Reminders · ' + option.name,
      description: 'Notifications for your scheduled reminders.',
      importance: 5,
      visibility: 1,
      vibration: true
    };
    if (option.sound) channel.sound = option.sound;
    await PushNotifications.createChannel(channel);
  }
}

async function register() {
  let permission = await PushNotifications.checkPermissions();
  if (permission.receive !== 'granted') permission = await PushNotifications.requestPermissions();
  if (permission.receive !== 'granted') throw new Error('Notification permission was not granted.');
  await createChannels();
  await PushNotifications.register();
}

async function initialize(options = {}) {
  onToken = typeof options.onToken === 'function' ? options.onToken : null;
  if (ready) {
    if (token && onToken) await onToken(token, SOUND_OPTIONS[selectedSound()].channelId);
    return { token, sound: selectedSound() };
  }
  await PushNotifications.addListener('registration', async result => {
    token = result.value;
    localStorage.setItem('remind-native-fcm-token', token);
    try {\n      if (onToken) await onToken(token, SOUND_OPTIONS[selectedSound()].channelId);\n      if (tokenResolve) { tokenResolve(token); tokenResolve = null; tokenReject = null; }\n    } catch (error) {\n      if (tokenReject) { tokenReject(error); tokenResolve = null; tokenReject = null; }\n      throw error;\n    }
  });
  await PushNotifications.addListener('registrationError', error => {
    console.error('Native push registration failed', error);
    window.dispatchEvent(new CustomEvent('remind-native-error', { detail: 'Could not register this device for background notifications.' }));
  });
  await PushNotifications.addListener('pushNotificationReceived', notification => {
    window.dispatchEvent(new CustomEvent('remind-native-notification', { detail: notification }));
  });
  await PushNotifications.addListener('pushNotificationActionPerformed', action => {
    const url = action.notification?.data?.url;
    if (url) window.location.href = url;
  });
  ready = true;
  await register();
  return { token, sound: selectedSound() };
}

async function setSound(key) {
  if (!SOUND_OPTIONS[key]) throw new Error('Unknown notification sound.');
  localStorage.setItem('remind-native-sound', key);
  await createChannels();
  if (token && onToken) await onToken(token, SOUND_OPTIONS[key].channelId);
  return SOUND_OPTIONS[key].name;
}

window.remindNative = {
  initialize,
  register,
  setSound,
  getSound: selectedSound,
  getToken: () => token,
  isAvailable: () => !!window.Capacitor?.isNativePlatform?.()
};

window.dispatchEvent(new Event('remind-native-ready'));
