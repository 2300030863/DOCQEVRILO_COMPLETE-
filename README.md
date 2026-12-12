# DocQevrilo — Secure Document Vault & Private Cloud Sharing

**Live Project:** [DocQevrilo — Secure Document Vault & Private Cloud Sharing](https://docqevrilo.vercel.app/)

DocQevrilo is a full-stack **MERN** (MongoDB, Express.js, React.js, Node.js) secure document management, encrypted cloud storage, AI-assisted analysis, and zero-cloud peer-to-peer (P2P) sharing platform.

---

## Key Features

- **Authentication & Session Security:** Registration with email OTP / one-click verification, JWT access tokens with `jti` revocation, single-use refresh-token rotation with replay detection, Security PIN protection, and password recovery.
- **Encrypted Document Vault:** Multi-file automatic ZIP bundling, AES-256-GCM at-rest encryption (`DQVENC1` envelope), and private object storage in **Backblaze B2** (no plaintext file bytes or access codes stored in MongoDB).
- **Controlled Access-Code Sharing:** SHA-256 hashed access codes, configurable expiration (`1h`, `24h`, etc.), max-download limits with atomic slot reservation, burn-after-download, and instant revocation.
- **Live P2P Sharing (Socket.IO + WebRTC):** Direct browser-to-browser encrypted file transfer (`Argon2id` + `AES-256-GCM` chunking) without storing shared files in the cloud.
- **AI Document Assistant (Google Gemini):** On-demand document summarization, Q&A chat, and quiz generation (core vault operations work independently if AI is unavailable).
- **Admin & WAF Security Console:** Role-based admin dashboard, user/document management, sanitized `ActivityLog` audit trail, platform announcements, and DeepShield WAF telemetry/IP jail.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, Vite, React Router, Tailwind CSS, Socket.IO Client |
| **Backend** | Node.js, Express 5, Mongoose, Helmet, Rate Limiting |
| **Database** | MongoDB / MongoDB Atlas (`users`, `documents`, `shares`, `activitylogs`, `online_shares`, auth/WAF collections) |
| **File Storage** | Backblaze B2 (S3-compatible API) + AES-256-GCM at-rest encryption |
| **Real-Time** | Socket.IO + WebRTC (P2P signaling & transfer) |
| **AI** | Google Gemini (`@google/genai`) |

---

## Project Structure

```text
DOCQEVRILO_COMPLETE-/
├── backend/
│   ├── src/
│   │   ├── config/database.js        # MongoDB connection manager
│   │   ├── models/                   # Mongoose schemas (User, Document, Share, ActivityLog, OnlineShare, etc.)
│   │   └── services/                 # authDbService, documentDbService, adminDbService, onlineShareDbService
│   ├── server.js                     # Express API + Socket.IO server entry point
│   ├── authRoutes.js                 # Forgot/reset password routes
│   ├── adminRoutes.js                # Admin & security console routes
│   ├── onlineShareRoutes.js          # Live P2P sharing session routes
│   ├── b2.js                         # Backblaze B2 storage integration
│   ├── cryptoAtRest.js               # AES-256-GCM encryption/decryption
│   ├── firewall.js                   # DeepShield WAF middleware
│   └── .env.example                  # Environment template
├── frontend/
│   ├── src/
│   │   ├── pages/                    # Dashboard, Login, Register, OnlineShare, AdminDashboard, etc.
│   │   ├── components/               # Vault UI, AI modal, QR & sharing components
│   │   ├── services/                 # authService, aiService, WebRTC & P2P crypto services
│   │   └── config/api.js             # API base URL resolver
│   └── package.json
└── .gitignore
```

---

## How to Clone and Run Locally

### Prerequisites
- **Node.js** `>= 18.0.0` and **npm**
- **MongoDB** (local MongoDB Community Server on `127.0.0.1:27017` or a **MongoDB Atlas** cluster)
- Optional for full features: Backblaze B2 bucket credentials, Brevo API key (email OTPs), and Gemini API key (AI assistant)

### 1. Clone the Repository
```bash
git clone https://github.com/2300030863/DOCQEVRILO_COMPLETE-.git
cd DOCQEVRILO_COMPLETE-
```

### 2. Configure Backend Environment
```bash
cd backend
cp .env.example .env
```
*(On Windows PowerShell: `Copy-Item .env.example .env`)*

Open `backend/.env` and set at minimum:
```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/docqevrilo_frigga
JWT_SECRET=replace_with_at_least_32_random_characters
CODE_HASH_SECRET=replace_with_at_least_32_random_characters
FRONTEND_ORIGIN=http://localhost:5173
FRONTEND_URL=http://localhost:5173
```
*(For production or MongoDB Atlas, replace `MONGODB_URI` with your `mongodb+srv://...` connection string and add your `B2_*`, `BREVO_*`, `GEMINI_API_KEY`, and `ENCRYPTION_MASTER_KEY` values.)*

### 3. Install Dependencies & Start Backend
```bash
npm install
npm run dev
```
The backend will start on `http://localhost:5000` (health check: `GET http://localhost:5000/api/status`).

### 4. Install Dependencies & Start Frontend
Open a second terminal in the repository root:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## Running Verification Tests

From the `backend/` directory (with MongoDB running):
```bash
node test-mongodb-foundation.js
node test-auth-mongodb.js
node test-document-mongodb.js
node test-admin-mongodb.js
node test-online-share-mongodb.js
node test-p2p-crypto.js
```
