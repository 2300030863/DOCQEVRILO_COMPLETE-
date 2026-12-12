# DocQevrilo – Secure Academic Document Management Platform

**Frigga Cloud Labs – Software Developer Intern Assessment**  
**Live Project:** [DocQevrilo — Secure Document Vault & Private Cloud Sharing](https://docqevrilo.vercel.app/)  
**Repository:** [https://github.com/2300030863/DOCQEVRILO_COMPLETE-.git](https://github.com/2300030863/DOCQEVRILO_COMPLETE-.git)

DocQevrilo is a secure academic document management and sharing platform designed for students and faculty. It allows users to upload, organize, access, and share academic documents securely using hashed access codes, AES-256-GCM at-rest encryption, zero-cloud WebRTC peer-to-peer transfers, and AI-powered document summarization, question answering, and quiz generation.

---

## 1. Features and Functionality

### User Authentication and Security
- User registration and login (`bcryptjs` password hashing).
- Email OTP and one-click link verification.
- Password recovery and reset.
- JWT-based authentication with `jti` revocation.
- Single-use refresh-token rotation with replay detection and logout.
- Security PIN setup, verification, and OTP recovery.
- Role-based access control (`user` / `admin`).

### Document Management
- Multi-file automatic ZIP bundling and upload.
- View, preview, and download documents.
- Update document metadata (`name`, `expiry`, `storage_mode`, `max_downloads`, `delete_after_download`).
- Delete documents with Backblaze B2 + MongoDB coordination.
- Search and filter documents.
- Track document views and downloads.
- Strict backend ownership and permission checks.

### Secure Document Sharing
- Generate SHA-256 hashed document access codes.
- Share documents via access code or QR code.
- Access-code verification and regeneration.
- Share expiration, max-download limits with atomic slot reservation, burn-after-download, and revocation.
- Encrypted file storage at rest using AES-256-GCM (`DQVENC1` envelope).

### AI-Powered Features
- Document summarization.
- Ask questions about uploaded documents (document Q&A).
- Generate quizzes from document content.
- AI integration through Google Gemini API (`@google/genai`), with core vault operations functioning independently when AI is unavailable.

### Admin Dashboard
- Admin authentication (`issuer: "docqevrilo-admin"`).
- User management (search, status activation/suspension, role updates, email verification, password reset, protected deletion).
- Document management and expired-record purging.
- Dashboard statistics (`GET /api/admin/overview`).
- Sanitized `ActivityLog` audit trail.
- Persistent platform announcement management.
- DeepShield WAF security event and IP jail monitoring.

### Real-Time Sharing
- Socket.IO-based real-time signaling.
- WebRTC-based peer-to-peer sharing (`Argon2id` + `AES-256-GCM` chunking, zero cloud file storage).
- QR-based session joining.
- Session expiration, recipient slot leases, and recipient limits.

---

## 2. Technologies Used

| Category | Technologies |
|---|---|
| Frontend | React 19, Vite, JavaScript, React Router |
| UI | Tailwind CSS, Lucide Icons |
| Backend | Node.js, Express 5 |
| Database | MongoDB / MongoDB Atlas, Mongoose |
| Authentication | JWT (`jsonwebtoken`), `bcryptjs` |
| Real-time communication | Socket.IO, WebRTC |
| Cloud file storage | Backblaze B2 (`@aws-sdk/client-s3`) |
| File encryption | AES-256-GCM, Argon2id (P2P) |
| AI integration | Google Gemini API (`@google/genai`) |
| Email | Brevo API / Resend |
| Development tools | Git, GitHub, VS Code, Code0 |

---

## 3. Application Architecture

DocQevrilo follows a client-server architecture with dedicated cloud storage and real-time P2P channels.

```text
                 React Frontend
                 (Vite Application)
                        |
                        | REST API / HTTPS
                        |
                 Express Backend
                  (Node.js)
                        |
          +-------------+-------------+
          |             |             |
       MongoDB       Backblaze B2   Socket.IO
       Database      File Storage      |
          |             |           WebRTC
          |             |        Peer-to-Peer
          +-------------+
                        |
                   Gemini API
                 (AI Features)
```

### Architecture Responsibilities

**React Frontend**
- User interface and navigation.
- Authentication, vault dashboard, and document workflows.
- Admin dashboard and live P2P sharing UI.

**Node.js and Express Backend**
- REST API endpoints and DeepShield WAF middleware.
- Authentication, JWT lifecycle, and authorization.
- Document, sharing, admin, and audit operations.

**MongoDB**
- User accounts and authentication tokens (`users`, `refresh_tokens`, `revoked_jtis`, `account_otp_tokens`, `password_reset_tokens`, `otp_rate_limits`).
- Document metadata and sharing permissions (`documents`, `shares`, `online_shares`, `online_share_recipients`, `online_share_tickets`).
- Audit logs, announcements, and firewall rules (`activitylogs`, `announcements`, `firewall_rules`, `security_events`).

**Backblaze B2**
- Stores AES-256-GCM encrypted document archives.
- MongoDB stores metadata and `storageKey` references rather than document bytes.

**Socket.IO and WebRTC**
- Manage real-time signaling and direct browser-to-browser encrypted file transfer.

**Gemini API**
- Provides optional document summarization, Q&A, and quiz generation when configured.

---

## 4. Project Structure

```text
DOCQEVRILO_COMPLETE-/
│
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   └── database.js
│   │   ├── models/
│   │   │   ├── User.js
│   │   │   ├── Document.js
│   │   │   ├── Share.js
│   │   │   ├── ActivityLog.js
│   │   │   ├── OnlineShare.js
│   │   │   ├── AuthTokens.js
│   │   │   ├── SystemModels.js
│   │   │   └── index.js
│   │   └── services/
│   │       ├── authDbService.js
│   │       ├── documentDbService.js
│   │       ├── adminDbService.js
│   │       └── onlineShareDbService.js
│   │
│   ├── server.js
│   ├── authRoutes.js
│   ├── adminRoutes.js
│   ├── onlineShareRoutes.js
│   ├── firewall.js
│   ├── b2.js
│   ├── cryptoAtRest.js
│   ├── package.json
│   └── .env.example
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   └── config/
│   ├── package.json
│   └── index.html
│
├── README.md
└── .gitignore
```

---

## 5. Prerequisites

- Node.js 18 or later
- npm
- MongoDB Community Server (`127.0.0.1:27017`) or MongoDB Atlas
- Git
- Visual Studio Code

Optional external services:
- Backblaze B2 account for cloud document storage
- Gemini API key for AI features
- Brevo API key for OTP and recovery emails

---

## 6. Setup and Installation

### Step 1 – Clone the Repository

```bash
git clone https://github.com/2300030863/DOCQEVRILO_COMPLETE-.git
cd DOCQEVRILO_COMPLETE-
```

### Step 2 – Install Backend Dependencies

```bash
cd backend
npm install
```

### Step 3 – Configure Backend Environment Variables

Create a `.env` file inside `backend/` using [backend/.env.example](backend/.env.example) as the template:

```env
PORT=5000
NODE_ENV=development

MONGODB_URI=mongodb://127.0.0.1:27017/docqevrilo_frigga

JWT_SECRET=your_local_jwt_secret_at_least_32_chars
CODE_HASH_SECRET=your_code_hash_secret_at_least_32_chars
FRONTEND_ORIGIN=http://localhost:5173
FRONTEND_URL=http://localhost:5173
```

Configure the remaining optional variables as needed (`B2_*`, `ENCRYPTION_MASTER_KEY`, `GEMINI_API_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `ADMIN_EMAIL`).

**Security:** Never commit `.env` files, database passwords, API keys, JWT secrets, or encryption keys to GitHub.

### Step 4 – Install Frontend Dependencies

Open another terminal:

```bash
cd frontend
npm install
```

---

## 7. Running the Application

### Start MongoDB
Ensure your local MongoDB service is running (`mongodb://127.0.0.1:27017/docqevrilo_frigga`) or configure a MongoDB Atlas `mongodb+srv://...` connection string in `backend/.env`.

### Start Backend
From `backend/`:

```bash
npm run dev
```
*(Or `npm start` / `node server.js` — runs on `http://localhost:5000`.)*

### Start Frontend
From `frontend/`:

```bash
npm run dev
```
Vite will start on `http://localhost:5173`. Open that URL in your browser.

---

## 8. Testing and Validation

The project includes MongoDB and cryptography integration test scripts:

| Test file | Purpose |
|---|---|
| `backend/test-mongodb-foundation.js` | MongoDB connection and model foundation |
| `backend/test-auth-mongodb.js` | Authentication workflows (13 scenarios) |
| `backend/test-document-mongodb.js` | Document management and sharing (16 scenarios) |
| `backend/test-admin-mongodb.js` | Admin and audit functionality (10 scenarios) |
| `backend/test-online-share-mongodb.js` | Online sharing and session management (10 scenarios) |
| `backend/test-p2p-crypto.js` | Argon2id + AES-256-GCM P2P encryption (4 scenarios) |

Run from the project root:

```bash
node backend/test-mongodb-foundation.js
node backend/test-auth-mongodb.js
node backend/test-document-mongodb.js
node backend/test-admin-mongodb.js
node backend/test-online-share-mongodb.js
node backend/test-p2p-crypto.js
```

**Testing note:** Automated integration tests use isolated test records and clean up after execution. Live browser UI workflows, Brevo email delivery, and multi-browser WebRTC peer-to-peer transfers should also be verified manually in the browser.

---

## 9. Screenshots and Demonstration

**Live Project:** [https://docqevrilo.vercel.app/](https://docqevrilo.vercel.app/)

| Vault Dashboard | User Workspace |
| --- | --- |
| ![Vault Dashboard](frontend/public/images/welcome/hero-dashboard-preview.png) | ![User Workspace](frontend/public/images/welcome/user-workspace-console.png) |

| How It Works | Admin Management Console |
| --- | --- |
| ![How It Works](frontend/public/images/welcome/how-it-works-steps.png) | ![Admin Console](frontend/public/images/welcome/admin-management-system.png) |

---

## 10. AI Development Experience – Code0

During the development of DocQevrilo, **Code0** (the VS Code AI development extension) was used as an AI-assisted development tool alongside manual code review and integration testing.

### Code0 Development Activities

| No. | Development task | Code0 assistance and verification |
|---|---|---|
| 1 | Codebase analysis | Explored the existing React frontend and Express backend (`server.js`, `authRoutes.js`, `adminRoutes.js`, `onlineShareRoutes.js`) and inventoried all legacy SQL queries and local JSON fallbacks. |
| 2 | MongoDB integration | Assisted with Mongoose models (`User`, `Document`, `Share`, `ActivityLog`, `OnlineShare`, `AuthTokens`, `SystemModels`) and `database.js` connection handling; verified with `test-mongodb-foundation.js`. |
| 3 | Authentication migration | Migrated registration, login, OTP verification, refresh-token rotation, JWT revocation, and password reset into `authDbService.js`; verified with `test-auth-mongodb.js`. |
| 4 | Document & sharing migration | Migrated document CRUD, ownership checks, share revocation, and Backblaze B2 deletion coordination into `documentDbService.js` and `onlineShareDbService.js`; verified with `test-document-mongodb.js` and `test-online-share-mongodb.js`. |
| 5 | Debugging & testing | Investigated `ObjectId` vs. `Number(id)` coercion bugs, `OnlineShare` snake_case/camelCase mismatches, and `loginLimiter` test isolation; verified all 5 MongoDB suites and `npm run build`. |

*(Retain only activities you personally performed with Code0 and attach Code0 interaction screenshots in `screenshots/` if required.)*

### Responsible Use of AI
- Reviewed all generated code before integrating it.
- Checked implementations against existing API contracts and security requirements.
- Executed automated test suites and builds rather than relying on assumptions.
- Kept `.env` secrets, API keys, and credentials out of Git history.

---

## 11. Security Considerations

- `bcryptjs` password and Security PIN hashing.
- JWT authentication with `jti` revocation and single-use refresh-token rotation.
- SHA-256 hashed OTPs, reset tokens, and document access codes.
- Backend `ObjectId` ownership and authorization checks on every protected route.
- AES-256-GCM at-rest file encryption (`DQVENC1`) and Argon2id + AES-256-GCM P2P E2EE.
- DeepShield WAF middleware, Helmet headers, CORS allowlist, and rate limiting.
- Sanitized `ActivityLog` audit records.

---

## 12. Current Limitations and Future Improvements

- Local MongoDB (`127.0.0.1:27017`) is configured for development; production deployment on Render requires a **MongoDB Atlas** `mongodb+srv://...` URI.
- End-to-end browser automation (Playwright/Cypress) and multi-network WebRTC TURN relay testing can be expanded further.

---

## 13. Developer

**Project:** DocQevrilo  
**Assessment:** Frigga Cloud Labs – Software Developer Intern  
**Repository:** [https://github.com/2300030863/DOCQEVRILO_COMPLETE-.git](https://github.com/2300030863/DOCQEVRILO_COMPLETE-.git)  
**Live Project:** [https://docqevrilo.vercel.app/](https://docqevrilo.vercel.app/)
