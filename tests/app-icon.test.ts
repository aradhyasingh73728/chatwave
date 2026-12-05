import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CHATWAVE_APP_ICONS,
  getAppIconVariant,
  isValidAppIconId,
} from '../src/lib/appIcon.js';

const ROOT = process.cwd();

test('App Icon Catalog: defines 8 valid unique variants including pink, pastel, and default Emerald Classic', () => {
  assert.equal(CHATWAVE_APP_ICONS.length, 8);
  const ids = new Set(CHATWAVE_APP_ICONS.map((v) => v.id));
  assert.equal(ids.size, 8);
  assert.equal(isValidAppIconId('default'), true);
  assert.equal(isValidAppIconId('pink'), true);
  assert.equal(isValidAppIconId('pastel'), true);
  assert.equal(isValidAppIconId('midnight'), true);
  assert.equal(isValidAppIconId('unknown-icon'), false);
  assert.equal(getAppIconVariant('default').aliasClass, '.MainActivityDefault');
  assert.equal(getAppIconVariant('pink').aliasClass, '.MainActivityPink');
  assert.equal(getAppIconVariant('pastel').aliasClass, '.MainActivityPastel');
});

test('AndroidManifest: uses activity-alias components for launcher icons while keeping deep links on MainActivity', () => {
  const manifest = fs.readFileSync(
    path.resolve(ROOT, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );

  // MainActivity itself must NOT hold CATEGORY_LAUNCHER when activity-alias handles launcher switching
  const mainActivityBlock = manifest.match(/<activity[\s\S]*?<\/activity>/)?.[0] || '';
  assert.ok(mainActivityBlock.includes('android:name=".MainActivity"'));
  assert.equal(
    mainActivityBlock.includes('android.intent.category.LAUNCHER'),
    false,
    'CATEGORY_LAUNCHER must live on activity-alias entries, not MainActivity directly'
  );
  assert.ok(
    mainActivityBlock.includes('android:scheme="chatwave"'),
    'chatwave:// deep links must remain on MainActivity'
  );
  assert.ok(
    manifest.includes('android.permission.READ_CONTACTS'),
    'AndroidManifest must declare READ_CONTACTS permission for consent-only contact import'
  );

  // Each icon variant must have a matching <activity-alias> with targetActivity=".MainActivity"
  for (const variant of CHATWAVE_APP_ICONS) {
    const escapedAlias = variant.aliasClass.replace('.', '\\.');
    const aliasRegex = new RegExp(
      `<activity-alias[\\s\\S]*?android:name="${escapedAlias}"[\\s\\S]*?<\\/activity-alias>`
    );
    const aliasBlock = manifest.match(aliasRegex)?.[0];
    assert.ok(aliasBlock, `Missing activity-alias for ${variant.aliasClass}`);
    assert.ok(aliasBlock.includes('android:targetActivity=".MainActivity"'));
    assert.ok(aliasBlock.includes('android.intent.action.MAIN'));
    assert.ok(aliasBlock.includes('android.intent.category.LAUNCHER'));
    assert.ok(
      aliasBlock.includes(`@drawable/ic_launcher_cw_${variant.id}`),
      `Alias ${variant.aliasClass} must reference @drawable/ic_launcher_cw_${variant.id}`
    );

    if (variant.id === 'default') {
      assert.ok(aliasBlock.includes('android:enabled="true"'), 'Default alias must be enabled by default');
    } else {
      assert.ok(aliasBlock.includes('android:enabled="false"'), `Non-default alias ${variant.id} must start disabled`);
    }
  }
});

test('Android Drawable Resources: every launcher variant has API 23 fallback drawable, background gradient, and API 26 adaptive-icon XML', () => {
  const resDir = path.resolve(ROOT, 'android/app/src/main/res');

  for (const variant of CHATWAVE_APP_ICONS) {
    const legacyFile = path.join(resDir, 'drawable', `ic_launcher_cw_${variant.id}.xml`);
    const bgFile = path.join(resDir, 'drawable', `ic_cw_bg_${variant.id}.xml`);
    const adaptiveFile = path.join(resDir, 'drawable-anydpi-v26', `ic_launcher_cw_${variant.id}.xml`);

    assert.equal(fs.existsSync(legacyFile), true, `Missing legacy drawable: ${legacyFile}`);
    assert.equal(fs.existsSync(bgFile), true, `Missing bg drawable: ${bgFile}`);
    assert.equal(fs.existsSync(adaptiveFile), true, `Missing adaptive-icon: ${adaptiveFile}`);

    const adaptiveXml = fs.readFileSync(adaptiveFile, 'utf8');
    assert.ok(adaptiveXml.includes('<adaptive-icon'));
    assert.ok(adaptiveXml.includes(`<background android:drawable="@drawable/ic_cw_bg_${variant.id}"`));
    assert.ok(adaptiveXml.includes('<foreground android:drawable="@drawable/ic_cw_fg_'));
  }
});

test('Native Capacitor Plugins & Settings UI: AppIconPlugin and ContactsImportPlugin are registered in MainActivity and wired in SettingsScreen', () => {
  const pluginJava = fs.readFileSync(
    path.resolve(ROOT, 'android/app/src/main/java/com/chatwave/app/AppIconPlugin.java'),
    'utf8'
  );
  const contactsPluginJava = fs.readFileSync(
    path.resolve(ROOT, 'android/app/src/main/java/com/chatwave/app/ContactsImportPlugin.java'),
    'utf8'
  );
  const mainActivityJava = fs.readFileSync(
    path.resolve(ROOT, 'android/app/src/main/java/com/chatwave/app/MainActivity.java'),
    'utf8'
  );
  const settingsSource = fs.readFileSync(
    path.resolve(ROOT, 'src/components/SettingsScreen.tsx'),
    'utf8'
  );

  for (const variant of CHATWAVE_APP_ICONS) {
    assert.ok(
      pluginJava.includes(`com.chatwave.app${variant.aliasClass}`),
      `AppIconPlugin must map com.chatwave.app${variant.aliasClass}`
    );
  }
  assert.ok(pluginJava.includes('PackageManager.DONT_KILL_APP'));
  assert.ok(pluginJava.includes('createCustomPhotoShortcut'));
  assert.ok(pluginJava.includes('ShortcutManager'));
  assert.ok(mainActivityJava.includes('registerPlugin(AppIconPlugin.class);'));
  assert.ok(mainActivityJava.includes('registerPlugin(ContactsImportPlugin.class);'));
  assert.ok(contactsPluginJava.includes('Manifest.permission.READ_CONTACTS'));

  assert.match(settingsSource, /App Icon/);
  assert.match(settingsSource, /Apply Icon/);
  assert.match(settingsSource, /Reset to Default/);
  assert.match(settingsSource, /Use Your Own Photo as App Icon/);
  assert.match(settingsSource, /Choose Photo/);
  assert.match(settingsSource, /CHATWAVE_APP_ICONS/);
});
