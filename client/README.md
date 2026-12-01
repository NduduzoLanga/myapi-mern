# myAPI Admissions Portal

The client is a React/Vite applicant portal backed by Firebase Authentication,
Cloud Firestore and Cloud Storage. It is the first-phase admissions workspace;
the website spreadsheet, invitation-email delivery and payment gateway are not
connected yet.

## Run locally

```sh
npm install
npm run dev
```

The Firebase Web App configuration is in `src/firebase.js`. The registered app
and default Firestore database currently belong to the Firebase project
`azania2025-2y45g8`. To build and lint:

```sh
npm run lint
npm run build
```

## Firebase setup

1. Enable **Email/Password** and **Google** sign-in in Firebase Authentication.
2. Add the local and production portal domains to Authentication's authorized
   domains.
3. Create the default Cloud Storage bucket in `africa-south1` before using
   profile-picture and document uploads. The Firestore database is already
   provisioned in this region; its location cannot be changed.
4. Deploy `firestore.rules` and, after Storage is enabled, `storage.rules` from
   the repository root.
5. To grant staff access, create and verify the staff Firebase Authentication
   account, then create `admins/{uid}` in Firestore with `enabled: true`.
   Client-side writes to the `admins` collection are denied.
6. Populate the programme catalogue in **Programs & criteria** before creating
   applicant records. Programmes are closed by default; staff must explicitly
   open applications.

Google sign-in code is included, but the provider must be enabled in the
Firebase Console before it can authenticate users. Applicants should register
or sign in with the verified email address used on their website application.
The portal links a matching applicant record by that email.

## Current operational boundaries

- Staff can create applicant records manually; spreadsheet synchronization and
  sending welcome/credential emails require a trusted server integration.
- Five weighted pre-review criteria are configured per programme. Scores are
  advisory and do not automatically approve or reject applicants.
- Assessment booking requests, confirmations, results and retake eligibility
  are managed by staff. Online proctoring itself is not integrated.
- Payments are a ledger: applicants submit a reference and optional proof,
  staff verify it, and verified payments update the displayed balance. No money
  is collected by this portal yet.
- Statements download as CSV. Email notifications, gateway payments, LMS links
  and spreadsheet synchronization are future integrations.

See [`../docs/platform-data-model.md`](../docs/platform-data-model.md) for the
Firestore collection layout and access model.
