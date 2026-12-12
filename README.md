# DocQevrilo — Secure Document Vault & Private Cloud Sharing

**Live Project:** [DocQevrilo — Secure Document Vault & Private Cloud Sharing](https://docqevrilo.vercel.app/)

> **“One Code. Simple Sharing.”** — *Documents. Security. Simplicity.*

DocQevrilo is a full-stack **MERN** (MongoDB, Express.js, React.js, Node.js) secure document management, encrypted cloud storage, AI-assisted analysis, and zero-cloud peer-to-peer (P2P) sharing platform.

---

## Main Purpose of This Website

Students, researchers, and teams frequently share PDFs, notes, presentations, lab reports, and sensitive files through messaging apps or unprotected cloud links that stay accessible forever, get forwarded without permission, or leak sensitive data.

**DocQevrilo was designed to solve this problem by giving users complete control over how their documents are stored, shared, and understood:**
- **Controlled Access Instead of Public Links:** Share documents using a single hashed access code (or QR code) with strict expiration timers, download caps, burn-after-download, and instant revocation.
- **Zero-Trust Cloud & Zero-Cloud P2P Options:** Store encrypted archives in private Backblaze B2 storage (AES-256-GCM) for asynchronous access, or stream files directly browser-to-browser over encrypted WebRTC (`Argon2id` + `AES-256-GCM`) without ever uploading them to a cloud server.
- **Built-in Academic & Document AI:** Summarize lengthy PDFs/notes, ask questions, and generate study quizzes directly inside the vault.
- **Accountability & Defense-in-Depth:** Every account, session, and admin action is protected by JWT `jti` revocation, refresh-token rotation, Security PINs, DeepShield WAF, and sanitized audit logging.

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

## Application Architecture

```mermaid
flowchart TD
  Client["React 19 + Vite Frontend<br/>(Dashboard · Auth · Sharing · Admin · AI Modal)"]
  API["Node.js + Express 5 REST API & Socket.IO<br/>(Helmet · DeepShield WAF · Rate Limiters · JWT Auth)"]
  Services["Modular Service Layer<br/>(authDbService · documentDbService · adminDbService · onlineShareDbService)"]
  Mongo["MongoDB / MongoDB Atlas<br/>(Users · Documents · Shares · ActivityLogs · OnlineShares · AuthTokens)"]
  B2["Backblaze B2 Storage<br/>(AES-256-GCM Encrypted Archives)"]
  P2P["WebRTC P2P DataChannel<br/>(Argon2id + AES-256-GCM Chunking)"]
  AI["Google Gemini AI<br/>(Summarization · Q&A · Quizzes)"]

  Client -->|"REST / HTTPS"| API
  Client <-->|"Socket.IO Signaling"| API
  Client <-->|"Zero-Cloud Direct Transfer"| P2P
  API --> Services
  Services --> Mongo
  API -->|"S3 SDK + DQVENC1 Envelope"| B2
  API -->|"Optional AI Analysis"| AI
```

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

---

## Screenshots & Live Demo

- **Live Deployment:** [https://docqevrilo.vercel.app/](https://docqevrilo.vercel.app/)

| Vault Dashboard | User Workspace |
| --- | --- |
| ![Vault Dashboard](frontend/public/images/welcome/hero-dashboard-preview.png) | ![User Workspace](frontend/public/images/welcome/user-workspace-console.png) |

| How It Works | Admin Management Console |
| --- | --- |
| ![How It Works](frontend/public/images/welcome/how-it-works-steps.png) | ![Admin Console](frontend/public/images/welcome/admin-management-system.png) |

---

## AI Development Experience (Code0)

During the transformation of DocQevrilo into a clean MERN-stack application, **Code0** (the VS Code AI coding extension) was used alongside manual code inspection and automated integration testing to accelerate analysis, migration, and debugging while preserving all existing security guarantees.

### 5 Specific Tasks Completed with Code0
1. **Codebase & SQL Dependency Audit:** Mapped every legacy TiDB/MySQL query, `local_*.json` fallback, and route handler across `backend/server.js`, `backend/db.js`, `backend/authRoutes.js`, `backend/adminRoutes.js`, and `backend/onlineShareRoutes.js`, and verified the final removal of `mysql2`.
2. **Mongoose Schema & Service Layer Design:** Designed and structured `User`, `Document`, `Share`, `ActivityLog`, `OnlineShare`, `AuthTokens`, and `SystemModels` schemas with `ObjectId` references, unique/query indexes, and TTL expiration policies, backed by `authDbService.js`, `documentDbService.js`, `adminDbService.js`, and `onlineShareDbService.js`.
3. **Authentication & Ownership Security Migration:** Migrated JWT `jti` revocation, single-use refresh-token rotation, OTP verification, and `String(ObjectId)` ownership checks without weakening rate limiters or exposing password/PIN hashes.
4. **Integration Test Suite & Debugging:** Built and debugged `test-mongodb-foundation.js`, `test-auth-mongodb.js` (13 scenarios), `test-document-mongodb.js` (16 scenarios), `test-admin-mongodb.js` (10 scenarios), and `test-online-share-mongodb.js` (10 scenarios)—including resolving `Number(id)` vs. `ObjectId` string mismatches and `loginLimiter` port isolation.
5. **Frontend Compatibility & Build Verification:** Verified that all existing React 19 + Vite API contracts (`/api/auth/*`, `/api/documents/*`, `/api/admin/*`, `/api/online-share/*`, `/api/announcement`) remained intact and passed `npm run build`.

*(Note: Review and add your own Code0 VS Code interaction screenshots in `screenshots/` if required by your submission checklist.)*
