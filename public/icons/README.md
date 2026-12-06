# ChatWave Custom PWA Icons

Place your custom PNG logo files in this folder (`public/icons/`) with these exact filenames and dimensions:

- `icon-192.png` — **192x192** PNG (standard home screen & favicon icon, `purpose: "any"`)
- `icon-512.png` — **512x512** PNG (Android splash screen & app launcher icon, `purpose: "any"`)
- `icon-maskable-512.png` — **512x512** PNG (Android adaptive/maskable icon with 10–15% safe-zone padding around the center logo, `purpose: "maskable"`)
- `apple-touch-icon.png` — **180x180** PNG (iPhone & iPad Safari Home Screen icon)

After adding these files, run `npm run build` before deploying so Vite copies them into `dist/icons/`.
