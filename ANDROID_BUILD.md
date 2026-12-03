# Android APK build

Capacitor packages the existing `client/` web app into a native Android app. Vercel continues to serve the same static client and API routes.

## Build and install on macOS

Install Node.js, Android Studio, and the Android SDK. From this repository directory run:

```sh
npm install
npm run sync:android
npm run build:android
```

The generated Android project already includes Internet, wake lock, and media playback foreground service permissions, plus a native MediaSession foreground service and notification controls. Capacitor's custom plugin forwards those controls to the persistent web audio player.

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. To install it on a connected device with USB debugging enabled:

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Alternatively, open the generated `android/` folder in Android Studio and use **Build > Build Bundle(s) / APK(s) > Build APK(s)**.

## Website APK download

Publish the generated APK at `client/downloads/omonk-android.apk` (create the directory if needed), or change the download link in `client/index.html` to the URL used by your GitHub Release. The APK binary is not committed to the web source tree.
