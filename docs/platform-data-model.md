# Admissions portal data model

The portal's source of truth is Firebase Authentication and Cloud Firestore.
The default Firestore database is in `africa-south1` (Johannesburg). The client
uses the modular Firebase Web SDK.

## Collections

| Path | Purpose | Client access |
| --- | --- | --- |
| `admins/{uid}` | Staff access allowlist. `enabled: true` assigns the staff role. | A user may read their own access record; clients cannot write records. Seed staff through Firebase Console or a trusted server. |
| `adminProfiles/{uid}` | Verified staff member's name, work location and versioned access acknowledgement. | An enabled administrator may create and update only their own profile; admin data remains inaccessible until setup is complete. Other fully set-up administrators may read staff profiles. |
| `invitations/{invitationId}` | Random, one-time password-setup capability with recipient, linked application, expiry and delivery/claim state. | Staff create and manage invitations after a completed pre-review. An unexpired pending link can read its own invitation and can be claimed only by its matching verified email. |
| `users/{uid}` | Verified account identity, portal-access marker, editable profile summary, picture URL and theme preference. | New participant profiles and legacy profiles gain portal access only in a valid invitation claim. The owner may then update only summary, picture, theme and update timestamp. Staff can read profiles. |
| `programs/{programId}` | Programme costs, payment instructions, application availability, proof/retake policy, exactly five weighted pre-review criteria and a 0–100 soft-review threshold. | Verified accounts may read; staff create and update. Programmes start closed. |
| `applications/{applicationId}` | Applicant identity, programme snapshot, screening scores, standing and workflow stage. | Staff create and manage. A verified account can read a matching email record and claim it once by attaching its UID. |
| `applications/{applicationId}/participant/{section}` | Participant declarations: `affordability`, `assessment` and `offer`. | Applicant owns their submission fields; staff manage assessment and offer terms. |
| `applications/{applicationId}/timeline/{eventId}` | Append-only activity trail with actor, action, summary and timestamp. | Applicant and staff can read; the authenticated actor can append; clients cannot edit or delete events. |
| `payments/{paymentId}` | Payment amount, reference, optional private proof path and verification status. | Applicant submits; staff verify or reject. Only verified records reduce the balance. |
| `financialAidRequests/{requestId}` | Applicant aid request and staff decision. | Applicant submits and reads; staff reviews and updates status. |
| `supportTickets/{ticketId}` | Shared support request from the website or admissions portal, owner, category, page context, admin claim, status and optional resolution rating. | Applicants read their own portal tickets; staff read the queue. Ticket mutations go through the website support API. |
| `supportTickets/{ticketId}/replies/{replyId}` | Append-only conversation messages shared by website follow-up links and portal tickets. | Ticket owner and staff read replies; the support API appends replies and sends email notifications. |

Unknown paths are denied by default. Records are not client-deletable. The
rules validate required fields and types on creates and updates, restrict
applicant writes to their own records, keep staff membership out of
user-controlled profiles, and require an emailed, unexpired, one-time invitation
and verified matching email before participant access is granted. Staff access
is seeded separately in `admins/{uid}`; a verified administrator must complete
their own `adminProfiles/{uid}` setup and acknowledge the portal's access and
data-handling requirements before staff workspace data loads. Previously
self-registered profiles do not retain participant access without that claim.

## Workflow values

Applications move through `screening`, `affordability`, `assessment`, `review`,
`offer` and `enrolled`. A staff member controls transitions. An applicant stays
in screening until the administrator completes the five-criterion review and
Zoho accepts the one-time setup email; the email claim then links the account
and application atomically. The five-criterion
score is calculated using each criterion's configured weight and is compared
with the programme's configurable soft-review threshold for a staff-facing
recommendation. It is advisory, not an automated admission decision; staff
must complete and save all five ratings before sending the invitation.

Assessment records distinguish `requested`, `scheduled`, `completed` and
`retake-available`. Staff set the grade aggregate and result; each programme
controls whether a failed assessment may be retaken. Applicant offer responses
can only accept the presented terms; staff control the financial terms.

## Queries used by the client

- Staff subscribe to all documents in `applications`, `payments`,
  `supportTickets` and `financialAidRequests`.
- Applicants query `applications` by their assigned `applicantUid` only after
  their one-time invitation is claimed; their payment, ticket and aid queries
  filter by `applicantUid`.
- Signed-in accounts subscribe to `programs`.
- Applicant case timelines and participant sections are read by document path.

The rules are shaped to permit those queries while denying cross-applicant
reads. The authenticated website API reads the existing `Admissions` Google
Sheet and upserts current application rows into Firestore; waitlist rows are
excluded. It uses the website's existing Google service-account variables and
Firebase ID tokens, so no additional Firebase service-account key is needed.

The website's `/api/support/tickets` endpoint creates tickets from public
website pages and authenticated admissions accounts in the same collection.
It sends Zoho notifications to the support mailbox and applicant, keeps web
follow-ups attached to the original ticket, and lets claimed administrators
reply or resolve tickets. Resolved tickets may receive one 1–5 rating and an
optional comment; the admin queue calculates each administrator's average
from their assigned, rated tickets. The Vercel Google service account must
have permission to access Cloud Firestore in addition to its existing Sheets
access. Public follow-up links use an opaque ticket reference and keyed access
token; the Firestore document stores only the token hash.

Public website answers are a page-aware, curated guidance matcher, not a
generative AI response. It offers approved quick answers and routes individual
cases to a support ticket rather than inventing policy or admissions decisions.

## Invitations and website integration

- Staff use **Sync website applications** in Applicants to import new rows and
  refresh spreadsheet-derived applicant details. Existing workflow decisions
  and participant progress are retained on refresh.
- Once the five-aspect review is saved, staff use **Approve & email setup link**.
  The portal creates a random invitation identifier with a 72-hour expiry and
  asks the website API to deliver the setup link through Zoho SMTP as
  `programs.team@azania-paragon.institute`.
- The invite page lets the applicant set a password or use Google sign-in.
  Email verification is required; the invitation and application claim are
  committed together, and a participant profile is created only when needed.
  The link cannot be used a second time.
- The website Vercel project needs `ZOHO_SMTP_PASSWORD` (already configured),
  `SPREADSHEET_ID`, and its existing Google service-account variables.
  Optional mail/URL overrides are `ZOHO_SMTP_HOST`, `ZOHO_SMTP_PORT` and
  `PORTAL_URL`. Defaults target `smtp.zoho.com:465` and the Firebase Hosting
  portal. The Firebase Hosting origin must remain in the API CORS allowlist if
  a different production portal domain is configured.
- The portal build is hosted on Firebase Hosting. Deploy the site API changes
  with the website's Vercel project and deploy Firestore/Storage rules with the
  portal's Firebase project.
- Payment-provider checkout remains intentionally unconfigured.

## Provisioning still required

- Enable Google and Email/Password providers and authorized domains in Firebase
  Authentication.
- Provision the Firebase Storage bucket in `africa-south1` before uploads can
  work, then deploy `storage.rules`.
- Create the initial staff allowlist document through Firebase Console or a
  trusted Admin SDK service.
- Confirm production Firebase Auth authorized domains include the portal
  domain and configure its email-verification template.
- Configure Zoho's SMTP password on the website Vercel project for every
  environment where invitation delivery is needed.
- Select and integrate a payment provider later; payment submissions currently
  remain manual records verified by staff.
