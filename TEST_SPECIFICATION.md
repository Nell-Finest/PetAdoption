# Integration Test Specification

## Scope

The integration suite verifies the React application's PHP HTTP API against PostgreSQL. It starts a local PHP server on port `8765`, preserves session cookies and CSRF tokens, and uses the demo staff and admin accounts seeded by `seed.php`.

## Environment prerequisites

- Apache/PostgreSQL is not required for the suite; the PHP built-in server is used.
- PostgreSQL `pet_adoption` database is available and initialized with `schema.sql`.
- Demo staff and admin accounts exist (run `seed.php`).
- PHP `pdo_pgsql` and Node.js 18 or newer are available.
- Set `PHP_BINARY` if PHP is not installed at `C:\xampp\php\php.exe`.

## Run

```powershell
npm.cmd test
```

For a build-only frontend check:

```powershell
npm.cmd run build
```

## Test matrix

| Area | Cases |
|---|---|
| Public API | Available pet listing; unauthenticated session |
| Registration | Create adopter, reject duplicate email |
| Authentication | Adopted login, CSRF session, profile update, password update, password validation, logout |
| Authorization | Unauthenticated stats returns `401`; role-protected staff/admin routes |
| Pet management | Staff lists all pets, creates, reads, edits, and deletes a profile |
| Health records | Staff creates, lists, and deletes a pet health record |
| Applications | Adopter submits, duplicate submission is rejected, staff moves it to review, staff approves |
| Adoption decisions | Approved pet becomes adopted, history is created, final decision cannot change |
| Admin | Lists accounts, deactivates/reactivates adopter, reads activity log |
| Dashboard data | Staff/admin stats include application/adoption totals |
| Data cleanup | Test pet and cascading adoption records are deleted; adopter session is logged out |

## Isolation

The suite uses timestamped registration data and deletes the test pet as the final cleanup step. Because the schema does not expose account deletion, the temporary integration adopter account remains inactive? No; the suite reactivates it after the admin check. It may remain in the database. Remove it from PostgreSQL when strict database cleanliness is required.
