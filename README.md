# FarmExpensePredictor

A farm expense tracking and prediction application built with Flask and Firebase.

## Setup

### 1. Install backend dependencies

```bash
cd backend
pip install -r requirements.txt
```

### 2. Configure Firebase credentials (required for authentication)

> **Security:** Never commit Firebase service account keys to version control.
> The file `backend/firebase-service-account.json` is listed in `.gitignore` and must
> be kept out of the repository at all times.
>
> If a key has already been exposed in Git history, **revoke it immediately** in the
> [Google Cloud Console → IAM & Admin → Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts)
> and generate a new key.

#### Option A – Environment variable (recommended for production / CI)

Set the entire service account JSON as a single environment variable:

```bash
export FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account","project_id":"...","private_key":"-----BEGIN PRIVATE KEY-----\n...","client_email":"...",...}'
```

#### Option B – Local file (recommended for local development)

1. Download your service account key from the Firebase console:
   **Project Settings → Service Accounts → Generate new private key**

2. Save the downloaded file as `backend/firebase-service-account.json`
   (this path is already git-ignored).

3. Optionally override the file path via the `FIREBASE_SERVICE_ACCOUNT_PATH` env var:

   ```bash
   export FIREBASE_SERVICE_ACCOUNT_PATH=/path/to/my-service-account.json
   ```

#### Option C – Application Default Credentials (GCP / Cloud Run)

When running on Google Cloud infrastructure you can rely on
[Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials)
by attaching the appropriate service account to the compute resource. No key file is
needed in that scenario.

### 3. Configure other environment variables

Copy `.env.example` to `.env` and fill in the values:

```bash
cp .env.example .env
```

| Variable | Description | Default |
|---|---|---|
| `SECRET_KEY` | Flask session secret key | `dev-secret-key-CHANGE-IN-PRODUCTION` |
| `DATABASE_URL` | SQLAlchemy database URI | `sqlite:///farm_tracker.db` |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Full service account JSON string | _(none)_ |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Path to service account key file | `firebase-service-account.json` |
| `N8N_WEBHOOK_URL` | n8n webhook URL for expense notifications | _(cloud default)_ |

### 4. Run the backend

```bash
cd backend
python app.py
```

### 5. Serve the frontend

Open `frontend/index.html` in a browser or serve with any static file server:

```bash
cd frontend
python -m http.server 8000
```

## Security Notes

- **Rotate any previously exposed Firebase service account keys** immediately.
- Never commit `.env`, `*.json` credential files, or any secrets to version control.
- Use strong, random values for `SECRET_KEY` in production.
