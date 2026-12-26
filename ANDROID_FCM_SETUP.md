# MACHROUI Android push setup

The Android wrapper uses Firebase Cloud Messaging (FCM). Do not commit Firebase private service-account keys.

## Firebase Android app
1. Open Firebase Console and select/create the Firebase project for MACHROUI.
2. Add an Android app with package name exactly `dz.machroui.app`.
3. Download its `google-services.json` file.
4. In GitHub repository Settings → Secrets and variables → Actions, create secret `MACHROUI_GOOGLE_SERVICES_JSON` and paste the complete JSON file contents.
5. Run the workflow `Build MACHROUI Android APK`. The generated APK is available in the workflow Artifacts.

## Server credentials
1. In Firebase Console → Project settings → Service accounts, generate a private key for the Firebase Admin SDK.
2. In Render service environment variables, add `FIREBASE_SERVICE_ACCOUNT_JSON` with the complete service-account JSON content. Never paste it into source code, GitHub files, or chat.
3. Redeploy the Render service after adding the variable.

## Device registration
A user signs in to the MACHROUI Android app and opens the seller dashboard or customer dashboard. The app requests Android notification permission and registers its FCM token against that authenticated account. The token is removed automatically by Firebase when invalid on next send.

## Notification behavior
New orders and customer cancellations notify the seller; order status changes notify the customer. Notifications use Android's `machroui_orders_v1` channel and open the relevant dashboard section when tapped. Android 13+ requires notification permission. Device battery restrictions and user notification settings can still delay or suppress delivery.
