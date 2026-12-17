#!/usr/bin/env node
// Builds a free OTA "patch" bundle: ota/bundle-<version>.zip + ota/latest.json
// Usage: OTA_BASE_URL=https://<user>.github.io/<repo> node scripts/release-ota.mjs "what changed"
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'

const base = (process.env.OTA_BASE_URL || '').replace(/\/$/, '')
if (!base) {
  console.error('Set OTA_BASE_URL, e.g. https://<user>.github.io/<repo>')
  process.exit(1)
}
const notes = process.argv[2] || ''
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const { version } = pkg
// Oldest APK build (versionCode) this web bundle runs on. Raise "minNative" in package.json only
// when the web code needs new native code; otherwise older APKs keep getting patches.
const minNative = Number(pkg.minNative ?? /versionCode\s+(\d+)/.exec(readFileSync('android/app/build.gradle', 'utf8'))[1])

execSync('npm run build', { stdio: 'inherit', env: { ...process.env, VITE_UPDATE_URL: `${base}/latest.json` } })
rmSync('ota', { recursive: true, force: true })
mkdirSync('ota')
const zip = `bundle-${version}.zip`
execSync(`cd dist && zip -qr ../ota/${zip} .`)
writeFileSync('ota/latest.json', JSON.stringify({ version, url: `${base}/${zip}`, notes, minNative }, null, 2))
writeFileSync('ota/index.html', `<meta charset="utf-8"><title>BuzzoluteLink updates</title><p>BuzzoluteLink ${version}</p>`)
console.log(`OTA ready: ota/${zip} + ota/latest.json (v${version}, minNative ${minNative})`)
