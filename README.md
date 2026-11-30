# Happy Tails Pet Adoption System

A React and Bootstrap frontend backed by a PHP JSON API and PostgreSQL. Every standard user account can browse and apply for pets as well as submit pets for rehoming, upload photos, track admin review, edit submissions, and view adoption inquiries. Branch-assigned staff and investigators can manage pet profiles, applications, and health records within their branch. Administrators can review and approve rehoming submissions, manage accounts, review system activity, and view platform-wide analytics.

## Project layout

```text
PetAdoption/
├── api.php                 # PHP API for authentication and system features
├── auth.php                # Backward-compatible API entry point
├── bootstrap.php           # PostgreSQL, session, CORS, and request helpers
├── config.php              # Database and frontend connection settings
├── schema.sql              # PostgreSQL tables, keys, constraints, and indexes
├── migration_multi_branch_management.sql # Additive branch migration for existing databases
├── migration_investigator_role.sql # Additive Investigator role migration
├── migration_branch_map_location.sql # Additive branch coordinates migration
├── seed.php                # Demo accounts and sample pets
├── uploads/pets/           # Uploaded pet photos
├── src/
│   ├── App.jsx             # React pages, dashboards, and workflows
│   ├── AnalyticsDashboard.jsx # Admin analytics, filters, and report exports
│   ├── api.js              # Session-aware API client
│   ├── main.jsx            # React and Bootstrap entry point
│   └── styles.css          # Responsive shelter theme
├── mobile/                 # Flutter Android and iOS app
├── index.html
├── package.json
└── vite.config.js
```

## Run locally with XAMPP and PostgreSQL

1. Install PostgreSQL and make sure its service is running. Start Apache in XAMPP.
2. In the PostgreSQL command prompt, create the application database:

   ```powershell
   psql -U postgres -c "CREATE DATABASE pet_adoption;"
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\schema.sql
   ```

   Run `schema.sql` once against a new, empty database. It creates the `users`, `pets`, pet-owner submission/photo/history, `adoption_applications`, application documents/status history/interviews, `pet_health_records`, `adoption_history`, notifications, and `activity_logs` tables. For an existing installation, back up the database and run the upgrades once:

   ```powershell
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_adoption_applications.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_account_terms.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_pet_owner_rehoming.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_unified_user_accounts.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_pet_rehoming_responses.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_email_verification.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_password_reset.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_analytics_indexes.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_multi_branch_management.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_investigator_role.sql
   psql -U postgres -d pet_adoption -f C:\xampp\htdocs\PetAdoption\migration_branch_map_location.sql
   ```

   Apply the multi-branch migration after the existing migrations above, then apply the Investigator and branch-location migrations. The branch migration creates a default **Main Branch**, backfills existing pets and branch-scoped records without deleting data, adds foreign keys and indexes, and introduces the `branch_admin` role. The location migration adds optional coordinates to existing branches without inventing locations; set each branch's actual location in Branch management. Existing `admin` accounts remain Super Admins. Super Admins can add/edit/deactivate branches and assign staff, investigators, or a branch administrator from the app; branch administrators, staff, and investigators are restricted to their active assigned branch by the API. Deactivated branches retain their records but are not available for public browsing or new assignments.

   Branch location selection and in-app branch directions use Leaflet with OpenStreetMap tiles, Photon for address search/reverse lookup, and the OpenStreetMap routing service (OSRM) for driving and walking routes; no API key is required. Directions stay on the internal `/branch-directions/{branch_id}` page and include the route line, distance, estimated time, and available turn-by-turn steps. The browser needs network access to those services. Map, geocoding, and routing results are shown in the app; the selected starting location is not saved to an account. Static hosts must serve the SPA entry point for `/branch-directions/{branch_id}` paths. Existing branches remain without coordinates until an administrator selects and saves their real location.

3. Edit `config.php` or set the corresponding `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASS` environment variables to match your PostgreSQL credentials. The frontend origin defaults to `http://localhost:5173`.
4. In XAMPP's active `php.ini`, enable the PostgreSQL PDO extension (`extension=pdo_pgsql`) and restart Apache. Set `upload_max_filesize=2M` and `post_max_size=24M` to support the maximum allowed pet photos and response documents in one submission. The PHP command-line runtime used for seeding must also have `pdo_pgsql` enabled.
5. Seed the demonstration accounts and sample pets:

   ```powershell
   C:\xampp\php\php.exe C:\xampp\htdocs\PetAdoption\seed.php
   ```

   Demo sign-ins: `admin@petadopt.test` / `Admin@12345` and `staff@petadopt.test` / `Staff@12345`. Change these passwords after signing in.

6. Configure SMTP environment variables for Apache: `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_ENCRYPTION` (`tls`, `ssl`, or `none`), and `MAIL_FROM_ADDRESS`. `MAIL_FROM_NAME` is optional and defaults to `Happy Tails Pet Adoption System`. Restart Apache after configuring them. Verification email delivery must be configured before users can register; codes are never returned by the API or written to application logs.
7. In a terminal at `C:\xampp\htdocs\PetAdoption`, install PHP and frontend dependencies and start Vite:

   ```powershell
   composer install
   npm.cmd install
   npm.cmd run dev
   ```

8. Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The PHP API is served by Apache at `http://localhost/PetAdoption/api.php`.

To use a different API URL, set `VITE_API_URL` before starting Vite, and set `FRONTEND_ORIGIN` to the exact browser origin in PHP's environment/config. The frontend sends session cookies and a per-session CSRF token to the API.

## Flutter mobile app

The Flutter client shares the existing PHP API, accounts, and database. See [mobile/README.md](./mobile/README.md) for API URL configuration, Android build instructions, iOS requirements, and mobile feature notes.

## Render free test deployment

The root `render.yaml` defines a test-only PHP API and PostgreSQL database in Render's Singapore region. The API initializes the current schema in an empty database; it does not copy or seed the local database.

Use this free setup only with synthetic test data. Render's free web service can sleep and loses local uploads when it restarts, and its free PostgreSQL database expires after 30 days. Do not use it for real accounts, adoption documents, or lasting pet-photo uploads. A live deployment needs paid persistent storage and a deliberate data-migration plan.

To try it, put the project in a private Git repository that you control, then create a Blueprint in Render from its `render.yaml`. Review the free resources before confirming. Once Render gives the API a public HTTPS URL, build a test APK with that URL as `API_BASE_URL`; see [mobile/README.md](./mobile/README.md). Configure SMTP credentials only as private Render environment variables if email verification is needed; never commit them or paste them into chat.

## Notes

- Uploaded photos are limited to JPG, PNG, and WebP files up to 2 MB. PHP execution is denied inside `uploads/pets/`.
- Password fields include a show/hide control; password values remain subject to the existing password hashing and authentication flow. Form errors are shown inline, with server-side validation retained as the authority.
- Pet listings display their branch, public browsing excludes inactive branches, and adopters can select a preferred active branch on an application. Pet, application, rehoming, health, account, and activity records are associated with branch IDs; branch transfers are limited to Super Admins.
- Standard users use one account for both adoption applications and pet rehoming. Contact details and address can be updated in the shared profile. Submissions begin in Pending review, remain private until admin approval, and can be returned for additional information or rejected. Requests stay in the admin pending queue as `Needs More Information`; owner responses become `Resubmitted for Review`. Approval publishes an Available listing. Submitters can view inquiries for their own pets but cannot approve applications; staff/admin manage adoption decisions.
- Rehoming submissions accept 1–6 photos. Submitter contact details are available to authorized administrators and are never included in public pet listing responses.
- Information requests, owner responses, review decisions, status changes, and response attachments are preserved in a chronological submission history. Supporting documents are stored outside the public web root. Apply `migration_pet_rehoming_responses.sql` after the rehoming and unified-account migrations on existing databases.
- New adoption applications create in-app notifications for the submitting user (when the pet was user-submitted) and active administrators. Applicants can review their own identity documents; submitters see applicant contact and care details, but not uploaded identity documents or the applicant's address.
- New installations use only the standard `adopter` role for all regular accounts. On an existing installation that previously had separate `pet_owner` accounts, `migration_unified_user_accounts.sql` converts those accounts to `adopter` while preserving their IDs and linked pets and applications.
- Adoption applications require a valid ID and accept JPG, PNG, or PDF documents up to 2 MB each. Documents are stored outside the public web root by default; set `ADOPTION_DOCUMENT_DIR` to another private, writable directory if needed. Access is through the authenticated application-details view.
- The application migration is for existing installations; apply it before using the extended application API. New installations should use the current `schema.sql`.
- Registration requires a full name, email, contact number, matching password confirmation, and acceptance of the Terms and Conditions. New accounts remain inactive until a 6-digit email code is verified; codes expire after five minutes, are hashed in the database, and can be resent after 60 seconds. Existing accounts are preserved as verified by `migration_email_verification.sql`. Profile email changes require verification of the new address before the account is updated.
- Password recovery uses a generic response that does not disclose whether an email is registered, hashed one-time codes, five-minute expiry, resend and attempt limits, and a short-lived single-use reset token. Reset passwords require at least eight characters with uppercase and lowercase letters, a number, and a special character. Successful resets increment the account auth version to revoke existing sessions and send a password-change notification. Apply `migration_password_reset.sql` to existing databases before deploying the updated API; new databases include the recovery table in `schema.sql`.
- If an earlier version of the email-verification migration was already applied, back up the database and rerun the updated migration to add the verification purpose and recipient-email fields.
- The default application workflow reserves an available pet when its first application is submitted. A rejection releases the pet; approval marks it adopted, records adoption history, and closes any other open applications.
- Administrators can open **Analytics** from the navigation or admin dashboard. The report view supports date ranges, pet and application status filters, reviewer filters, paginated tables, and CSV, XLSX, and PDF exports. Exports omit owner contact details and cap each export at 20,000 rows.
- Analytics counts and status breakdowns use database records; adoption transactions come from `adoption_history`, not approved listings. Email verification data is available only for its 30-day retention window, mail delivery failures are not recorded, health analytics distinguish recorded from unrecorded health notes, and the 48-hour review indicator is an attention flag rather than an SLA.
- Public pet images used for the seeded demo profiles are remote image URLs. Staff-uploaded photos are saved under `uploads/pets/`.
- This project intentionally does not implement payments, donations, GPS tracking, video consultations, or transportation.
