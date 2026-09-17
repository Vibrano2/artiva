# Artiva Production Deployment Guide (cPanel)

This guide walks you through deploying the **Artiva Frontend (React Single Page App)** and the **Artiva Standalone Backend (Node.js/Express API)** to your cPanel hosting environment.

---

## 📦 Deployment Packages

Running `npm run package:cpanel` generates two production-ready zip packages in [`deploy_cpanel/`](file:///c:/Users/USER/artiva/deploy_cpanel):

| Package | Purpose | Destination on cPanel |
| :--- | :--- | :--- |
| **`artiva-backend-cpanel.zip`** | Standalone Node.js Express API, Paystack webhooks, in-process 4-hour refund cron, and Phusion Passenger runner | `/home/username/api` (or your Node.js App root) |
| **`artiva-frontend-cpanel.zip`** | Production React build with Apache `.htaccess` SPA router, HTTPS redirection, and asset caching | `public_html/` or subdomain root (e.g. `app.yourdomain.com`) |

---

## Part 1: Deploying the Backend API (Node.js)

### Step 1: Create the Node.js Application in cPanel
1. Log in to your **cPanel Dashboard**.
2. Scroll to the **Software** section and click **"Setup Node.js App"**.
3. Click the **"Create Application"** button.
4. Fill in the application fields:
   - **Node.js version**: Select `18.x` or `20.x`
   - **Application mode**: `Production`
   - **Application root**: Enter `api` (cPanel will create `/home/username/api`)
   - **Application URL**: Select your subdomain (e.g., `api.yourdomain.com`) or route
   - **Application startup file**: Enter `app.js`
5. Click **Create**.

### Step 2: Upload and Extract Backend Files
1. Open **cPanel File Manager**.
2. Navigate to your application root directory (`/home/username/api`).
3. If cPanel generated a default `app.js`, delete or overwrite it.
4. Click **Upload** in the toolbar and select [`artiva-backend-cpanel.zip`](file:///c:/Users/USER/artiva/deploy_cpanel/artiva-backend-cpanel.zip).
5. Once uploaded, right-click `artiva-backend-cpanel.zip` and select **Extract** directly into `/home/username/api`.
6. Confirm the extracted files:
   - `app.js`
   - `server.js`
   - `src/`
   - `package.json`
   - `.htaccess`
   - `.env.example`

### Step 3: Configure Firebase Service Account & Environment Variables
Because cPanel is hosted outside Google Cloud, the backend authenticates with Firestore via a Firebase Service Account key:

1. **Obtain your Firebase Service Account JSON**:
   - Open the [Firebase Console](https://console.firebase.google.com/) and choose project `artiva-f24a8`.
   - Go to **Project Settings** (gear icon) ➔ **Service accounts** tab.
   - Click **"Generate new private key"** and download the `.json` file.
   - Rename the file to `serviceAccountKey.json` and upload it to `/home/username/api/`.

2. **Configure `.env`**:
   - In File Manager under `/home/username/api/`, copy `.env.example` to `.env`.
   - Fill in your production credentials:
     ```ini
     PORT=3000
     NODE_ENV=production
     FIREBASE_PROJECT_ID=artiva-f24a8
     FIREBASE_SERVICE_ACCOUNT_PATH=serviceAccountKey.json

     # Paystack Keys (sk_live_... for production)
     PAYSTACK_SECRET_KEY=sk_test_3c0b3b4d564cfaca1ec69a886d64a5e7c365636b
     PAYSTACK_PUBLIC_KEY=pk_test_3db8bb635c4bf988f72d69f4850a574a74f254e0

     # Admin UID
     ADMIN_UID=Vlw9L5wiNgbwMAcvs0bqyLdiBwl2
     ```

### Step 4: Install Dependencies & Start the App
1. Return to cPanel ➔ **"Setup Node.js App"**.
2. Click the edit (pencil) icon next to your application.
3. Under **Detected configuration files**, click **"Run NPM Install"**.
4. Once completed, click **"Restart"** at the top.

### Step 5: Verify Backend Health
Open your browser and navigate to:
- Health Check: `https://api.yourdomain.com/health` (should return `{"status":"healthy", "service":"Artiva Backend API", ...}`)

---

## Part 2: Deploying the Frontend (React SPA)

### Step 1: Upload to Document Root
1. In cPanel **File Manager**, navigate to `public_html/` (for main domain) or your subdomain root directory.
2. Ensure hidden files are visible (Click **Settings** in top right ➔ check **Show Hidden Files (dotfiles)** ➔ **Save**).
3. Upload [`artiva-frontend-cpanel.zip`](file:///c:/Users/USER/artiva/deploy_cpanel/artiva-frontend-cpanel.zip).
4. Right-click and **Extract** directly into the document root.
5. Verify `index.html` and `.htaccess` are present at the root.

---

## Part 3: Webhooks & Cron Setup

### 1. Paystack Webhook Configuration
1. Open your [Paystack Dashboard](https://dashboard.paystack.com/) ➔ **Settings** ➔ **Preferences**.
2. In the **Live Webhook URL** field, enter:
   `https://api.yourdomain.com/paystackWebhook` (or `https://api.yourdomain.com/api/payments/webhook`)
3. Save changes.

### 2. Optional: cPanel Scheduled Tasks (Cron)
The backend has an internal `node-cron` scheduler that runs automatically while the server is active. If your host puts idle Node apps to sleep, configure a cPanel Cron Job:
1. In cPanel, open **Cron Jobs**.
2. Under **Common Settings**, select **Once Every 5 Minutes** (`*/5 * * * *`).
3. Command:
   ```bash
   curl -s "https://api.yourdomain.com/api/cron/check-no-response" > /dev/null 2>&1
   ```
