# BuzzoluteLink

แอป Android สำหรับฟังคลิป Buzzolution Pack + CEP Pack แบบเล่นเบื้องหลังได้ (ปิดจอก็ยังฟังต่อ)

## ติดตั้งบนมือถือ
1. ส่งไฟล์ `BuzzoluteLink-1.0.apk` เข้ามือถือ (LINE / Google Drive / สายUSB)
2. แตะไฟล์ → อนุญาต "ติดตั้งแอปที่ไม่รู้จัก" ให้แอปที่ใช้เปิดไฟล์
3. เปิดแอป → อนุญาตการแจ้งเตือน (ใช้แสดงปุ่มควบคุมบนหน้าจอล็อก)
4. ตั้งค่า (ไอคอนมุมขวาบน) → "ให้เล่นเบื้องหลังได้ไม่สะดุด" → อนุญาต

## Build เอง (ฟรีทั้งหมด)
```bash
npm install
npm run build && npx cap sync android
cd android && ./gradlew assembleRelease
# ไฟล์: android/app/build/outputs/apk/release/app-release.apk
```
ต้องใช้ Node 24, JDK 21, Android SDK 37 หรือใช้ GitHub Actions (`.github/workflows/android.yml`) build ให้ฟรี

**สำคัญ:** เก็บ `android/keystore/buzzolute-release.jks` + `android/keystore.properties` ไว้ให้ดี
ถ้าหาย จะอัปเดตแอปทับของเดิมไม่ได้ (ต้องลบแล้วลงใหม่ ประวัติการฟังจะหาย — สำรองไว้ได้จากเมนูตั้งค่า)

## โครงสร้าง
- `src/data/buzzPacks.json` — รายการ Pack 1–15 (สร้างจาก `scripts/packs.txt`)
- `src/lib/player.ts` — ตัวเล่น YouTube + บันทึกเวลาที่ฟังค้าง
- `src/lib/store.ts` — ความคืบหน้า, CEP, ตัวกรอง (เก็บในเครื่อง)
- `android/.../PlaybackService.java` — foreground service + media notification
- `android/.../BuzzWebView.java` — ให้ WebView เล่นต่อเมื่อปิดจอ

## อัปเดตแบบ Patch (OTA) ฟรี — ไม่ต้องติดตั้ง APK ใหม่
1. เอาโปรเจกต์ขึ้น GitHub แล้วเปิด Settings → Pages → Source: **GitHub Actions**
2. แก้โค้ด/ข้อมูล → ขยับ `"version"` ใน `package.json` (เช่น 1.5.0 → 1.5.1) → push ขึ้น `main`
3. Workflow `ota.yml` จะ build แล้ววาง `latest.json` + `bundle-x.y.z.zip` ไว้ที่ `https://<user>.github.io/<repo>/`
4. แอปเช็กเองตอนเปิด/กลับเข้าแอป → โหลดเบื้องหลัง → ขึ้นแถบ "อัปเดตพร้อมแล้ว" (หรือใช้เองตอนเปิดครั้งถัดไป)

- APK ที่ build จาก Actions รู้ที่อยู่อัปเดตเอง; APK ที่ build ในเครื่อง ให้วางลิงก์ `…/latest.json` ใน ตั้งค่า → อัปเดตแอป → ตั้งค่าขั้นสูง
- ถ้าแก้ส่วน native (widget, เล่นเบื้องหลัง, ไอคอน, permission) ต้องขยับ `versionCode` ใน `android/app/build.gradle` → แอปเก่าจะขึ้นว่า "ต้องติดตั้ง APK ใหม่" แทนการพัง
- ถ้า patch ใหม่เปิดไม่ขึ้น แอปจะย้อนกลับเวอร์ชันเดิมให้อัตโนมัติ
- ทำมือ: `OTA_BASE_URL=https://<user>.github.io/<repo> node scripts/release-ota.mjs "สิ่งที่เปลี่ยน"` แล้วอัปโหลดโฟลเดอร์ `ota/` ไปโฮสต์ static ฟรีที่ไหนก็ได้
