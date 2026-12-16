# NCERT Samajh — Netlify deployment

This project is a static frontend plus two Netlify Functions:
- `generate`: calls Gemini without exposing the API key in the browser.
- `sync`: stores and retrieves chapter data in MongoDB Atlas.

## Project structure

```text
ncert-samajh/
├── public/
│   └── index.html
├── netlify/
│   └── functions/
│       ├── generate.mjs
│       └── sync.js
├── package.json
├── netlify.toml
├── .gitignore
└── SETUP.md
```

## 1. Create MongoDB Atlas database

1. Create a free cluster at https://cloud.mongodb.com/.
2. In **Database Access**, create a database user and a strong password.
3. In **Network Access**, allow `0.0.0.0/0` because Netlify function egress IPs can change. Use a dedicated least-privilege database user; do not reuse an administrator account.
4. In **Connect → Drivers**, copy the MongoDB connection URI. URL-encode special characters in the database password.
5. The function creates/uses database `ncert_samajh` and collection `chapters` by default.

## 2. Create a Gemini API key

1. Create a key at https://aistudio.google.com/apikey.
2. Do not paste it into `index.html`, GitHub, or this repository.
3. Add it only as a Netlify environment variable in the next step.

## 3. Push the project to GitHub

Create a repository and upload the contents of this project folder. Do not upload `node_modules`, `.env` files, or any API keys.

## 4. Connect GitHub to Netlify

1. Open https://app.netlify.com/.
2. Choose **Add new project → Import an existing project**.
3. Select your GitHub repository.
4. Build command: leave blank.
5. Publish directory: `public`.
6. Functions directory: `netlify/functions` (already set in `netlify.toml`).
7. Deploy the project.

## 5. Add environment variables in Netlify

Open **Project configuration → Environment variables** and add these variables. Give them Functions runtime scope (and do not commit their values to GitHub).

| Variable | Value |
|---|---|
| `GEMINI_API_KEY` | Your Gemini API key |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` (optional; frontend model setting can override it) |
| `MONGODB_URI` | Your MongoDB Atlas connection URI |
| `MONGODB_DB` | `ncert_samajh` |
| `SYNC_SECRET` | A long random passcode, at least 32 characters |

After adding or changing variables, trigger a new deploy so the functions receive them.

Generate a strong sync passcode locally if needed:
- macOS/Linux: `openssl rand -hex 32`
- PowerShell: `[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))`

## 6. Enable cloud sync on the website

1. Open your deployed `.netlify.app` site.
2. Expand **Cloud sync (MongoDB Atlas)** on the home page.
3. Enter the same `SYNC_SECRET` value configured in Netlify.
4. Select **Sync now**.
5. After the first sync, the app will attempt to sync local chapter changes automatically.

The sync passcode is a shared credential for this site's chapter store. Anyone who knows it can read and modify the synced chapter data. Do not share it publicly.

## 7. Test before sharing

- Home page loads over HTTPS.
- **Settings → Test AI connection** reports success.
- Upload a small PDF or image (combined upload size must be 3.5 MB or less).
- Generate notes and confirm MCQs appear.
- Reload the page and confirm local chapters remain.
- Enter the sync passcode and use **Sync now**.
- Open the same site in another browser, enter the passcode, and confirm chapters download.
- Download a local backup before testing restore.

## Important limits and security notes

- Netlify synchronous Functions have a 6 MB buffered request/response limit. Base64 encoding increases file size, so this frontend limits combined source files to 3.5 MB.
- The existing app stores chapters in browser `localStorage`; browser-local data is not automatically shared unless Cloud sync is enabled.
- Gemini keys are now read only by the `generate` function from `GEMINI_API_KEY`. The browser no longer sends a key to Google or stores one in localStorage.
- The sync passcode is not user-account authentication. This setup is best for a personal/private study site or a small trusted group. For a public multi-user product, add proper user sign-in and per-user database authorization before inviting the public.
- Configure API quotas and billing alerts in Google AI Studio / Google Cloud. A public website can still be used to consume your Gemini quota even though the key is hidden.
- MongoDB Atlas network access `0.0.0.0/0` allows connection attempts from any IP; protect the database with a strong, least-privilege database user and password.
- Keep periodic JSON backups using the app's **Download backup** feature.
- If a function fails, inspect **Netlify → Functions → Logs**. Never paste secret values into support chats or screenshots.

## Local development

Install Node.js 20+ and run:

```bash
npm install
npm install --save-dev netlify-cli
npx netlify dev
```

For local Functions, copy `.env.example` to `.env`, replace the placeholders with your real values, and never commit `.env`. Netlify CLI loads local environment variables for development.
