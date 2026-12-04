# Education Revolution Institute — Production Deployment & Operations Guide

## 1. Environment Variables (Server-Side Only)
Configure secrets in your hosting / AI Studio Secrets panel (never prefix secrets with `VITE_`):

### Authentication, Sessions & Persistence
- `SESSION_SECRET`: Strong random HMAC-SHA256 secret (minimum 32 characters) for signing `eri_session` HttpOnly cookies and Bearer session tokens.
- `SESSION_TTL_HOURS`: Session expiration window (default `24`).
- `ERI_DB_PATH`: Optional custom filesystem path for the SQLite auth/notifications/admissions database (`data/eri_auth_erp.sqlite` by default).

### Mobile OTP Providers (Twilio / MSG91) & Firebase Phone Auth
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`: Enables server-side SMS OTP delivery (`/api/auth/student/send-otp`, `/api/auth/student/forgot-password`, `/api/auth/admin/forgot-password`).
- `TWILIO_INTERNATIONAL_ENABLED`: Set `"true"` to permit non-`+91` OTP delivery when supported by your Twilio sender.
- `TWILIO_ALLOWED_COUNTRIES`: Comma-separated list of allowed dialing codes (e.g., `+91,+971,+44,+65`).
- `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`: Alternative Indian (`+91`) SMS OTP provider if Twilio is not configured.
- **Firebase Phone Authentication Fallback**: When server SMS secrets are unset, ERI supports Firebase Phone Auth (`RecaptchaVerifier` + `signInWithPhoneNumber`) and verifies the resulting Firebase ID token server-side via `adminAuth.verifyIdToken()`. Enable **Phone** under Firebase Console → Authentication → Sign-in method if using this path.

### Email Admin Alerts (Optional — Resend)
- `RESEND_API_KEY`: Enables automated admin email alerts when new enquiries or student registrations arrive.
- `NOTIFY_FROM_EMAIL`: Verified sender address for Resend.
- `ADMIN_ALERT_EMAIL`: Destination administrator inbox for alerts.

### AI, Live Studio & Messaging
- `GEMINI_API_KEY`: Enables teacher PDF/topic AI question generation (`/api/ai/generate-questions`) and student adaptive learning recommendations (`/api/ai/adaptive-recommendations`).
- `WHATSAPP_ACCESS_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID`: Enables official Meta WhatsApp Business Cloud API fee reminders and broadcast notifications (`POST /api/whatsapp/dispatch`).
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`: Configures LiveKit WebRTC SFU room streaming alongside the real-time Firestore classroom whiteboard & Q&A chat.

### Online Payments (Intentionally Disabled in Phase 2)
- `RAZORPAY_ENABLED="false"`: Razorpay checkout, signature verification, and webhooks return HTTP `503` in Phase 2. Offline/counter fee receipts remain active in **Fee Management**.

## 2. Super Admin (+91 7319785754) & Firebase Console Setup
1. Open **Portal Login → Admin tab**.
2. On first deployment (`initialized: false`), enter **`+91 7319785754`** and create your strong Super Admin password (hashed via bcrypt cost 12; never stored in plaintext or hardcoded in source).
3. Public admin registration for any other mobile number is blocked (`403`).
4. Open **Firebase Console → Authentication → Sign-in method**:
   - Ensure **Email/Password**, **Google**, and optionally **Phone** providers are enabled.
   - Add your production custom domain to **Authentication → Settings → Authorized domains**.
5. Bootstrap Google Admin (`educationrevolution90@gmail.com`) continues to receive `admin` role upon verified Google sign-in.

## 3. Firestore Rules & Verification Commands
Before any deployment, validate and run the full test/lint/build suite:
```bash
npx eslint firestore.rules
bun test firestore.rules.test.ts tests/eri.integration.test.ts
npm run lint
npm run build
```

## 4. Production Server Start
Build the Vite frontend and start the Express server on port `3000`:
```bash
npm run build
npm start
```
The server validates both `eri_session` cookies/Bearer tokens and Firebase ID tokens via `firebase-admin/auth`, enforces role & self-only access controls, and serves `dist/index.html` for all SPA routes.

## 5. Custom Classroom Assets Note
On the Portal Login branding panel (`src/pages/LoginPage.tsx`), the authentic classroom photograph (`IMAGES.smartBoardHeart`) is served directly from `/public/assets/classroom-pic.png` (or configured asset path).
