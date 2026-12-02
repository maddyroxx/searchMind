# Authentication and local-data migration

## Architecture

Authentication is handled by Supabase Auth. The browser uses its publishable/anon
key for email/password signup, login, persisted sessions, token refresh, and
logout. FastAPI validates each bearer access token with the Supabase Auth
`/auth/v1/user` endpoint and uses the returned user ID as the only owner identity.
No service-role key or private credential is needed in the browser or backend.

Document metadata and study progress remain in `backend/library.db`. The
extracted page text remains in `backend/extracted_docs/`, and vector chunks remain
in the local `backend/chroma_db/`. This release does not move uploaded content to
cloud object storage: the current backend has no cloud-storage integration, and
the original PDF bytes are not retained by the existing application.

## Supabase setup

1. Create a Supabase project and enable Email provider/password sign-in in
   **Authentication → Providers**. Configure email confirmation as desired, and
   add `http://localhost:5173` to the project's allowed redirect URLs for local
   signup confirmation.
2. Set the project URL and publishable/anon key in `backend/.env`:

   ```dotenv
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_ANON_KEY=your-publishable-or-anon-key
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-secret
   ```

3. Set the same project URL and publishable/anon key in
   `frontend/.env.local`:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
   VITE_API_BASE_URL=http://127.0.0.1:8000
   ```

   The frontend key is the public publishable/anon key only. Never put a
   Supabase service-role key in any `VITE_*` variable. The service-role key is
   required only in the backend environment because the server stores and
   streams private PDF objects.
4. Restart both development servers after changing environment variables.

## Private PDF storage

The backend creates the `user-pdfs` bucket as private on first PDF upload if it
does not exist. If it already exists and is public, uploads are rejected rather
than making the bucket public or using it. You can also create it manually in
Supabase **Storage → New bucket** with name `user-pdfs` and **Public bucket**
turned off. No database URL, migration script, or frontend storage key is
required.

New uploads are stored at
`{verified-user-id}/{document-id}/{sanitized-filename}`. SQLite records this
storage path. Original-PDF viewing/downloading is streamed through the
authenticated FastAPI route after verifying document ownership; no public URL
or service-role key is sent to the browser. Deleting a document also deletes
its cloud object after the ownership check.

Existing extracted text, local Chroma vectors, document IDs, and ownerless
legacy records are not copied, deleted, or reassigned by enabling cloud PDF
storage. Previously uploaded PDFs whose original bytes were never persisted
have no cloud object; upload them again to store the original PDF.

### Two-account storage check

1. Configure the backend-only `SUPABASE_SERVICE_ROLE_KEY` and the existing
   frontend/backend Supabase URL and anon-key variables, then restart both
   development servers.
2. Sign in as Account A, upload a small valid PDF, and confirm the upload
   succeeds. Open **Saved Library** and choose **Original PDF** to download it.
3. Sign out, sign in as Account B, and confirm Account A's document is absent
   from Account B's Library.
4. While signed in as Account B, request
   `GET /api/pdf/library/<Account-A-document-id>/file` using Account B's session
   (or try opening that ID through the Library UI). It must return `404` and
   must not download the file.
5. Sign back in as Account A and confirm the same original PDF can still be
   downloaded.

Do not paste or share the service-role key. Rotate it in Supabase if it has ever
been exposed outside trusted backend configuration.

## Google OAuth provider setup

1. In Supabase, enable **Authentication → Providers → Google** and supply the
   Google OAuth client ID and client secret from Google Cloud Console.
2. In Google Cloud Console, add the Supabase callback URL shown by the provider
   setup (typically `https://<project-ref>.supabase.co/auth/v1/callback`) as an
   authorized redirect URI for the Google OAuth client.
3. In Supabase **Authentication → URL Configuration**, set the local Site URL
   to `http://localhost:5173` and include `http://localhost:5173` in the
   Redirect URLs allow list. Add the production frontend origin there too when
   deploying.
4. The frontend starts Google sign-in with the current browser origin as
   `redirectTo`. Supabase JS detects the redirect callback and restores the
   session before the app shows the authenticated workspace.

## Database migration and legacy documents

On startup, the backend adds nullable `owner_id` and `storage_path` columns to
`documents`, plus nullable `owner_id` to `study_progress` if they are missing,
then creates owner indexes. This is a
non-destructive migration: existing document IDs and rows are retained, and
existing owner fields stay `NULL`. It does not infer owners from filenames,
local files, or vector records.

Every PDF endpoint now requires a valid user session. Library listing and every
open, rename, delete, retrieval, Ask Anything, Notes, Exam Prep, page, and saved
progress operation also checks that the document's owner matches the session.
Legacy rows with `owner_id IS NULL` remain on disk but are intentionally
unavailable through the API until explicitly reassigned.

### Optional administrator reassignment

Do not bulk-assign old documents to the first user who signs in. Before
reassignment, make a backup of `library.db`, `extracted_docs/`, and `chroma_db/`.
An administrator should verify the intended account ID in the Supabase
dashboard and obtain document ownership evidence from the user. Then, from a
trusted local administrative SQLite session, update both owner fields for only
the verified document IDs in one transaction. Example:

```sql
BEGIN IMMEDIATE;
UPDATE documents SET owner_id = '<verified-supabase-user-id>'
WHERE document_id = '<verified-document-id>' AND owner_id IS NULL;
UPDATE study_progress SET owner_id = '<verified-supabase-user-id>'
WHERE document_id = '<verified-document-id>' AND owner_id IS NULL;
COMMIT;
```

Confirm each `UPDATE` affected the expected row count before committing. Do not
expose an administrative reassignment endpoint or use a service-role key in the
frontend. Reassignment changes metadata only; existing document IDs, text files,
and Chroma vectors are unchanged.

A future cloud-storage migration can copy the existing text/PDF assets and
vectors while retaining document IDs, verify each copy, and only then switch
storage reads. It is intentionally separate from this ownership rollout.

## Local checks

From the workspace root in PowerShell:

```powershell
py -m venv backend\venv
.\backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt pytest
.\backend\venv\Scripts\python.exe -m pytest backend\test_auth_ownership.py -q
Set-Location frontend
npm install
npx vitest run src\App.test.jsx src\api.test.js src\components\AuthScreen.test.jsx
npm run lint
npm run build
```

To run the application locally, configure both environment files as above. Start
the backend with `Set-Location backend` followed by
`.\venv\Scripts\python.exe -m uvicorn main:app --reload`; start the frontend in a
second terminal with `Set-Location frontend` followed by `npm run dev`. The tests
mock Supabase token validation and use temporary SQLite databases; they do not
require a live Supabase project or modify the existing local library.
