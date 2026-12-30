import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { PushNotifications } from '@capacitor/push-notifications';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

window.Capacitor = Capacitor;

const SOUND_OPTIONS = {
  default: { channelId: 'reminders_default', name: 'Standard tone', sound: 'remind_default.wav' },
  chime: { channelId: 'reminders_chime', name: 'Soft chime', sound: 'remind_chime.wav' },
  bell: { channelId: 'reminders_bell', name: 'Classic bell', sound: 'remind_bell.wav' },
  digital: { channelId: 'reminders_digital', name: 'Digital tone', sound: 'remind_digital.wav' },
  alarm: { channelId: 'reminders_alarm', name: 'Phone alarm tone' }
};

let token = localStorage.getItem('remind-native-fcm-token') || '';
let onToken = null;
let ready = false;
let listenersReady = false;
let backButtonListenerReady = false;
let tokenWaiter = null;

function selectedSound() {
  let key = localStorage.getItem('remind-native-sound');
  if (!key) {
    key = 'alarm';
    localStorage.setItem('remind-native-sound', key);
  } else if (key === 'default' && localStorage.getItem('remind-alarm-tone-migrated') !== '1') {
    key = 'alarm';
    localStorage.setItem('remind-native-sound', key);
    localStorage.setItem('remind-alarm-tone-migrated', '1');
  }
  return SOUND_OPTIONS[key] ? key : 'alarm';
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
  if (permission.receive !== 'granted') {
    permission = await PushNotifications.requestPermissions();
  }
  if (permission.receive !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }
  await createChannels();
  await PushNotifications.register();
}

async function initialize(options = {}) {
  if (!backButtonListenerReady) {
    await App.addListener('backButton', () => {
      window.dispatchEvent(new Event('remind-native-back'));
    });
    backButtonListenerReady = true;
  }
  onToken = typeof options.onToken === 'function' ? options.onToken : null;
  if (ready) {
    if (token && onToken) await onToken(token, SOUND_OPTIONS[selectedSound()].channelId);
    return { token, sound: selectedSound() };
  }

  if (!listenersReady) {
    await PushNotifications.addListener('registration', async result => {
      token = result.value;
      localStorage.setItem('remind-native-fcm-token', token);
      try {
        if (onToken) await onToken(token, SOUND_OPTIONS[selectedSound()].channelId);
        if (tokenWaiter) {
          clearTimeout(tokenWaiter.timer);
          tokenWaiter.resolve(token);
          tokenWaiter = null;
        }
      } catch (error) {
        if (tokenWaiter) {
          clearTimeout(tokenWaiter.timer);
          tokenWaiter.reject(error);
          tokenWaiter = null;
        }
        console.error('Could not save the native notification token', error);
      }
    });

    await PushNotifications.addListener('registrationError', error => {
      console.error('Native push registration failed', error);
      const message = error?.error || 'Could not register this device for background notifications.';
      if (tokenWaiter) {
        clearTimeout(tokenWaiter.timer);
        tokenWaiter.reject(new Error(message));
        tokenWaiter = null;
      }
      ready = false;
      window.dispatchEvent(new CustomEvent('remind-native-error', { detail: message }));
    });

    await PushNotifications.addListener('pushNotificationReceived', notification => {
      window.dispatchEvent(new CustomEvent('remind-native-notification', { detail: notification }));
    });

    await PushNotifications.addListener('pushNotificationActionPerformed', action => {
      const url = action.notification?.data?.url;
      if (url) window.location.href = url;
    });
    listenersReady = true;
  }

  const tokenPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (tokenWaiter) {
        tokenWaiter = null;
        reject(new Error('Firebase did not return a device token. Check the Android notification setup.'));
      }
    }, 20000);
    tokenWaiter = { resolve, reject, timer };
  });

  try {
    await register();
    const registeredToken = await tokenPromise;
    ready = true;
    return { token: registeredToken, sound: selectedSound() };
  } catch (error) {
    if (tokenWaiter) {
      clearTimeout(tokenWaiter.timer);
      tokenWaiter = null;
    }
    ready = false;
    throw error;
  }
}

async function setSound(key) {
  if (!SOUND_OPTIONS[key]) throw new Error('Unknown notification sound.');
  localStorage.setItem('remind-native-sound', key);
  await createChannels();
  if (token && onToken) {
    try { await onToken(token, SOUND_OPTIONS[key].channelId); }
    catch (error) { console.warn('Sound preference will sync when the app reconnects.', error); }
  }
  return SOUND_OPTIONS[key].name;
}

async function requestMicrophonePermission() {
  let permission = await SpeechRecognition.checkPermissions();
  if (permission?.speechRecognition !== 'granted') {
    permission = await SpeechRecognition.requestPermissions();
  }
  if (permission?.speechRecognition !== 'granted') {
    throw new Error('Microphone permission was not granted. Enable Microphone for Remind in Android app permissions.');
  }
  return true;
}

async function startSpeechRecognition(language = 'en-NG') {
  const availability = await SpeechRecognition.available();
  if (!availability?.available) {
    throw new Error('Speech recognition is not available on this Android device.');
  }

  let permission = await SpeechRecognition.checkPermissions();
  if (permission?.speechRecognition !== 'granted') {
    permission = await SpeechRecognition.requestPermissions();
  }
  if (permission?.speechRecognition !== 'granted') {
    throw new Error('Microphone permission was not granted. Allow microphone access for Remind in Android settings.');
  }

  try {
    const result = await SpeechRecognition.start({
      language,
      maxResults: 1,
      partialResults: false,
      popup: false
    });
    const transcript = result?.matches?.[0]?.trim();
    if (transcript) return transcript;
  } catch (error) {
    if (language !== 'en-NG') throw error;
    console.warn('Nigerian English recognition unavailable; trying standard English.', error);
  }

  if (language === 'en-NG') {
    const fallback = await SpeechRecognition.start({
      language: 'en-US',
      maxResults: 1,
      partialResults: false,
      popup: false
    });
    const transcript = fallback?.matches?.[0]?.trim();
    if (transcript) return transcript;
  }
  return '';
}

async function speak(message) {
  const bridge = window.RemindAndroidSpeech;
  if (!bridge || typeof bridge.speak !== 'function') throw new Error('Native Android speech is unavailable.');
  bridge.speak(String(message || ''));
  return true;
}

async function startVoiceRecording() {
  const bridge = window.RemindAndroidSpeech;
  if (!bridge || typeof bridge.startRecording !== 'function') throw new Error('Native Android recording is unavailable in this build.');
  if (!bridge.startRecording()) throw new Error('Android could not start microphone recording. Check Remind microphone permission in Android settings.');
  return true;
}

async function stopVoiceRecording() {
  const bridge = window.RemindAndroidSpeech;
  if (!bridge || typeof bridge.stopRecording !== 'function') throw new Error('Native Android recording is unavailable in this build.');
  const encoded = bridge.stopRecording();
  if (!encoded) throw new Error('No audio was captured. Please try recording again.');
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: 'audio/mp4' });
}

async function playRecordedAudio(blob) {
  const bridge = window.RemindAndroidSpeech;
  if (!bridge || typeof bridge.playAudio !== 'function') throw new Error('Native Android audio playback is unavailable.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  bridge.playAudio(btoa(binary));
  return true;
}

async function stopSpeechRecognition() {
  try { await SpeechRecognition.stop(); } catch (error) {}
}

window.remindNative = {
  initialize,
  register,
  startSpeechRecognition,
  requestMicrophonePermission,
  stopSpeechRecognition,
  speak,
  playRecordedAudio,
  startVoiceRecording,
  stopVoiceRecording,
  minimizeApp: () => App.minimizeApp(),
  setSound,
  getSound: selectedSound,
  getToken: () => token,
  isAvailable: () => !!window.Capacitor?.isNativePlatform?.()
};

window.dispatchEvent(new Event('remind-native-ready'));
