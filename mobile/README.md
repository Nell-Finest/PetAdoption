# Happy Tails Mobile App

The Flutter app uses the existing PHP API and PostgreSQL database. It does not create a second account system. PHP session cookies and CSRF tokens are stored with `flutter_secure_storage` and sent with authenticated API requests.

## Configure the API

For an Android emulator with XAMPP running on the development computer:

```powershell
cd C:\xampp\htdocs\PetAdoption\mobile
C:\tools\flutter\bin\flutter.bat run --dart-define=API_BASE_URL=http://10.0.2.2/PetAdoption/api.php
```

For a physical Android device, use the development computer's LAN address instead of `10.0.2.2`, and make sure Apache is reachable through the local firewall. `API_BASE_URL` must be the full URL ending in `api.php`.

The debug Android manifest permits cleartext HTTP for local development. Use an HTTPS API URL for release builds:

```powershell
C:\tools\flutter\bin\flutter.bat build apk --release --dart-define=API_BASE_URL=https://your-domain.example/PetAdoption/api.php
```

Configure a release signing key in `android/app/build.gradle.kts` before distributing a production APK. iOS builds must be performed on macOS with Xcode; pass the same `--dart-define` value when building or running on iOS.

## Render test backend

The root `render.yaml` creates a free test API and PostgreSQL database. The database starts with the current schema and no user or pet records. Free Render services can sleep, uploaded files are temporary, and the free database expires after 30 days; do not use real accounts or documents with this deployment.

After deploying the Blueprint, use the HTTPS URL Render assigns to the API. Build a test APK with the actual URL (including `/api.php`):

```powershell
C:\tools\flutter\bin\flutter.bat build apk --debug --dart-define=API_BASE_URL=https://your-service.onrender.com/api.php
```

Replace `your-service` with the service name shown in Render. Email verification requires SMTP settings in Render's private environment variables.

## Development checks

```powershell
C:\tools\flutter\bin\flutter.bat pub get
C:\tools\flutter\bin\flutter.bat analyze
C:\tools\flutter\bin\flutter.bat test
C:\tools\flutter\bin\flutter.bat build apk --debug
```

The Android toolchain requires JDK 17 and the Android SDK platform/build tools used by the project. Check the local setup with `flutter doctor -v`.

## Included workflows

- Unified account registration, email-code verification, sign-in, profile editing, verified email changes, and password changes.
- Pet search with backend pagination and filtering; pet details and adoption applications with required identity document upload.
- Owner rehoming submissions with multiple photos, review history, edits, and responses to information requests.
- Adoption application tracking, in-app notifications, admin application and rehoming review, analytics, activity records, user activation controls, and administrator PDF documents.

Push notifications are not configured: the backend does not currently expose a push-token endpoint and the project has no Firebase credentials. The app displays the existing in-app notification inbox. Password recovery is likewise unavailable in the mobile client because the PHP API does not expose a password-reset endpoint.
