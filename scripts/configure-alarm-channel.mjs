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
    } else if (entry.isFile() && entry.name === 'MainActivity.java') {
      return fullPath;
    }
  }
  return null;
}

const mainActivity = findMainActivity(javaRoot);
if (!mainActivity) throw new Error('Capacitor MainActivity.java was not generated.');

let source = fs.readFileSync(mainActivity, 'utf8');
if (source.includes('REMIND_ALARM_CHANNEL')) {
  console.log('The Remind alarm-tone channel is already configured.');
  process.exit(0);
}

const channelSetup = \`
        // REMIND_ALARM_CHANNEL
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            final String channelId = "reminders_alarm";
            android.app.NotificationManager manager =
                getSystemService(android.app.NotificationManager.class);
            if (manager != null && manager.getNotificationChannel(channelId) == null) {
                android.net.Uri alarmTone =
                    android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_ALARM);
                android.media.AudioAttributes alarmAttributes =
                    new android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_ALARM)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                android.app.NotificationChannel channel =
                    new android.app.NotificationChannel(
                        channelId,
                        "Remind · Phone alarm tone",
                        android.app.NotificationManager.IMPORTANCE_HIGH
                    );
                channel.setDescription("Reminder alerts using the phone's current default alarm tone.");
                channel.setSound(alarmTone, alarmAttributes);
                channel.enableVibration(true);
                channel.setVibrationPattern(new long[] { 0, 500, 250, 500 });
                manager.createNotificationChannel(channel);
            }
        }
\`;

const superOnCreate = /super\.onCreate\(savedInstanceState\);/;
if (superOnCreate.test(source)) {
  source = source.replace(superOnCreate, match => match + '\n' + channelSetup);
} else {
  const method = \`
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
\${channelSetup}
    }
\`;
  const closingBrace = source.lastIndexOf('}');
  if (closingBrace < 0) throw new Error('Could not locate the MainActivity class closing brace.');
  source = source.slice(0, closingBrace) + method + '\n' + source.slice(closingBrace);
}

fs.writeFileSync(mainActivity, source);
console.log('Configured Remind notifications to use Android’s system alarm tone and alarm audio stream.');
