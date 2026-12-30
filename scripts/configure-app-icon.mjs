// Replaces Capacitor's default launcher icon and splash image with the official Remind logo (icon.svg).
import fs from 'node:fs';
import path from 'node:path';

const res = path.join('android', 'app', 'src', 'main', 'res');
if (!fs.existsSync(res)) throw new Error('Generated Android res directory was not found.');

fs.cpSync('android-res', res, { recursive: true });

fs.writeFileSync(path.join(res, 'values', 'ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#24179F</color>
</resources>
`);

for (const entry of fs.readdirSync(res)) {
  if (entry.startsWith('drawable')) fs.rmSync(path.join(res, entry, 'splash.png'), { force: true });
}
fs.writeFileSync(path.join(res, 'drawable', 'splash.xml'), `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/ic_launcher_background" />
    <item>
        <bitmap android:src="@drawable/remind_logo" android:gravity="center" />
    </item>
</layer-list>
`);
console.log('Applied the official Remind logo to the launcher icon and splash screen.');
