import fs from 'node:fs';
import path from 'node:path';

const gradleFile = path.join('android', 'app', 'build.gradle');
if (!fs.existsSync(gradleFile)) throw new Error('Android app Gradle file was not generated.');
const gradle = fs.readFileSync(gradleFile, 'utf8');
if (gradle.includes('REMIND_PERSISTENT_SIGNING')) {
  console.log('Persistent Remind signing is already configured.');
  process.exit(0);
}
const signing = `

// REMIND_PERSISTENT_SIGNING
android {
    signingConfigs {
        release {
            storeFile file(System.getenv('ANDROID_KEYSTORE_PATH'))
            storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
            keyAlias System.getenv('ANDROID_KEY_ALIAS')
            keyPassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            minifyEnabled false
        }
    }
}
android.defaultConfig.versionCode = Integer.parseInt(System.getenv('VERSION_CODE') ?: '1')
`;
fs.appendFileSync(gradleFile, signing);
console.log('Persistent Remind release signing configured.');
