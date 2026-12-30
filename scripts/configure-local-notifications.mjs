import fs from 'node:fs';
import path from 'node:path';

const manifestPath=path.join('android','app','src','main','AndroidManifest.xml');
if(!fs.existsSync(manifestPath))throw new Error('Generated Android manifest was not found.');
let manifest=fs.readFileSync(manifestPath,'utf8');
const permissions=[
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM'
];
for(const permission of permissions){
  if(manifest.includes('android:name="'+permission+'"'))continue;
  const declaration='    <uses-permission android:name="'+permission+'"/>\\n';
  const marker='<application';
  const index=manifest.indexOf(marker);
  if(index<0)throw new Error('Could not locate the application element in AndroidManifest.xml.');
  manifest=manifest.slice(0,index)+declaration+manifest.slice(index);
}
fs.writeFileSync(manifestPath,manifest);
console.log('Enabled Android notification and exact-alarm permissions for offline reminders.');
