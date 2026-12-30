import fs from 'node:fs';
import path from 'node:path';

const javaRoot = path.join('android', 'app', 'src', 'main', 'java');
if (!fs.existsSync(javaRoot)) throw new Error('Generated Android Java source directory was not found.');

function findMainActivity(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(fullPath);
      if (found) return found;
    } else if (entry.isFile() && entry.name === 'MainActivity.java') return fullPath;
  }
  return null;
}
const mainActivity = findMainActivity(javaRoot);
if (!mainActivity) throw new Error('Capacitor MainActivity.java was not generated.');
let source = fs.readFileSync(mainActivity, 'utf8');
const packageMatch = source.match(/^package\s+([\w.]+);/m);
if (!packageMatch) throw new Error('Could not determine the Android package name.');
const packageName = packageMatch[1];
const packageDir = path.dirname(mainActivity);
const bridgePath = path.join(packageDir, 'RemindSpeechBridge.java');
const bridgeSource = `package ${packageName};

import android.content.Context;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Locale;

public final class RemindSpeechBridge {
    private final Context context;
    private TextToSpeech textToSpeech;
    private boolean speechReady = false;
    private String pendingMessage;
    private MediaPlayer player;
    private MediaRecorder recorder;
    private File recordingFile;

    public RemindSpeechBridge(Context context) {
        this.context = context.getApplicationContext();
        textToSpeech = new TextToSpeech(this.context, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int result = textToSpeech.setLanguage(new Locale("en", "NG"));
                if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                    textToSpeech.setLanguage(Locale.US);
                }
                textToSpeech.setSpeechRate(1.0f);
                speechReady = true;
                if (pendingMessage != null) { textToSpeech.speak(pendingMessage, TextToSpeech.QUEUE_FLUSH, null, "remind-voice-response"); pendingMessage = null; }
            }
        });
    }

    @JavascriptInterface
    public void speak(String message) {
        if (textToSpeech == null || message == null || message.trim().isEmpty()) return;
        if (!speechReady) { pendingMessage = message; return; }
        textToSpeech.speak(message, TextToSpeech.QUEUE_FLUSH, null, "remind-voice-response");
    }

    @JavascriptInterface
    public synchronized boolean startRecording() {
        try {
            if (recorder != null) stopRecording();
            recordingFile = File.createTempFile("remind-recording-", ".m4a", context.getCacheDir());
            recorder = new MediaRecorder();
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioEncodingBitRate(128000);
            recorder.setAudioSamplingRate(44100);
            recorder.setOutputFile(recordingFile.getAbsolutePath());
            recorder.prepare();
            recorder.start();
            return true;
        } catch (Exception error) {
            if (recorder != null) { try { recorder.release(); } catch (Exception ignored) {} recorder = null; }
            if (recordingFile != null) { recordingFile.delete(); recordingFile = null; }
            return false;
        }
    }

    @JavascriptInterface
    public synchronized String stopRecording() {
        if (recorder == null || recordingFile == null) return "";
        try {
            recorder.stop();
            recorder.release();
            recorder = null;
            byte[] bytes = java.nio.file.Files.readAllBytes(recordingFile.toPath());
            recordingFile.delete();
            recordingFile = null;
            return Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Exception error) {
            if (recorder != null) { try { recorder.release(); } catch (Exception ignored) {} recorder = null; }
            if (recordingFile != null) { recordingFile.delete(); recordingFile = null; }
            return "";
        }
    }

    @JavascriptInterface
    public synchronized void playAudio(String base64Audio) {
        if (base64Audio == null || base64Audio.isEmpty()) return;
        try {
            byte[] bytes = Base64.decode(base64Audio, Base64.DEFAULT);
            File audioFile = File.createTempFile("remind-voice-", ".audio", context.getCacheDir());
            try (FileOutputStream output = new FileOutputStream(audioFile)) {
                output.write(bytes);
                output.flush();
            }
            if (player != null) {
                try { player.stop(); } catch (Exception ignored) {}
                player.release();
                player = null;
            }
            player = new MediaPlayer();
            player.setDataSource(audioFile.getAbsolutePath());
            player.setOnCompletionListener(mp -> {
                mp.release();
                synchronized (RemindSpeechBridge.this) { if (player == mp) player = null; }
                audioFile.delete();
            });
            player.setOnErrorListener((mp, what, extra) -> {
                mp.release();
                synchronized (RemindSpeechBridge.this) { if (player == mp) player = null; }
                audioFile.delete();
                return true;
            });
            player.prepareAsync();
            player.setOnPreparedListener(mp -> mp.start());
        } catch (Exception error) {
            if (player != null) { player.release(); player = null; }
        }
    }

    public void shutdown() {
        if (textToSpeech != null) {
            textToSpeech.stop();
            textToSpeech.shutdown();
            textToSpeech = null;
        }
        if (recorder != null) {
            try { recorder.stop(); } catch (Exception ignored) {}
            recorder.release();
            recorder = null;
        }
        if (recordingFile != null) { recordingFile.delete(); recordingFile = null; }
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            player.release();
            player = null;
        }
    }
}
`;
fs.writeFileSync(bridgePath, bridgeSource);

if (!source.includes('REMIND_NATIVE_SPEECH_FIELD')) {
  const classDeclaration = /(public class MainActivity[^\{]*\{)/;
  if (!classDeclaration.test(source)) throw new Error('Could not locate the MainActivity class declaration.');
  source = source.replace(classDeclaration, match => match + '\n    // REMIND_NATIVE_SPEECH_FIELD\n    private RemindSpeechBridge remindSpeechBridge;\n');
}
if (!source.includes('REMIND_NATIVE_SPEECH_BRIDGE')) {
  const setup = `
        // REMIND_NATIVE_SPEECH_BRIDGE
        remindSpeechBridge = new RemindSpeechBridge(this);
        getBridge().getWebView().addJavascriptInterface(
            remindSpeechBridge, "RemindAndroidSpeech"
        );
`;
  const superOnCreate = /super\.onCreate\(savedInstanceState\);/;
  if (!superOnCreate.test(source)) throw new Error('Could not locate MainActivity.onCreate.');
  source = source.replace(superOnCreate, match => match + '\n' + setup);
}
if (!source.includes('REMIND_NATIVE_SPEECH_SHUTDOWN')) {
  const shutdown = `
    // REMIND_NATIVE_SPEECH_SHUTDOWN
    @Override
    public void onDestroy() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().removeJavascriptInterface("RemindAndroidSpeech");
        }
        if (remindSpeechBridge != null) remindSpeechBridge.shutdown();
        super.onDestroy();
    }
`;
  const end = source.lastIndexOf('}');
  source = source.slice(0, end) + shutdown + '\n' + source.slice(end);
}
fs.writeFileSync(mainActivity, source);

const manifestPath = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) throw new Error('Generated Android manifest was not found.');
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android.intent.action.TTS_SERVICE')) {
  const queries = `
    <queries>
        <intent>
            <action android:name="android.intent.action.TTS_SERVICE" />
        </intent>
    </queries>
`;
  manifest = manifest.replace(/<application\b/, queries + '\n    <application');
  fs.writeFileSync(manifestPath, manifest);
}
console.log('Configured native Android text-to-speech, recorded-audio playback, and TTS service visibility.');
