# Admissions portal data model

The portal's source of truth is Firebase Authentication and Cloud Firestore.
The default Firestore database is in `africa-south1` (Johannesburg). The client
uses the modular Firebase Web SDK.

## Collections

| Path | Purpose | Client access |
| --- | --- | --- |
| `admins/{uid}` | Staff access allowlist. `enabled: true` assigns the staff role. | A user may read their own access record; clients cannot write records. Seed staff through Firebase Console or a trusted server. |
| `adminProfiles/{uid}` | Verified staff member's name, work location and versioned access acknowledgement. | An enabled administrator may create and update only their own profile; admin data remains inaccessible until setup is complete. Other fully set-up administrators may read staff profiles. |
| `invitations/{invitationId}` | Random, one-time password-setup capability with recipient, linked application group, bounded IDs of unclaimed sibling choices, expiry and delivery/claim state. A resend references its revoked predecessor in `resendOf`. | Staff create and manage invitations after a completed pre-review. Only a signed-in, verified account whose email matches the invitation can read or claim it. |
| `users/{uid}` | Verified account identity, portal-access marker, editable profile summary, private Drive picture reference, social-profile URLs and theme preference. | New participant profiles and legacy profiles gain portal access only in a valid invitation claim. The owner may then update only summary, picture, approved social links, theme and update timestamp. Staff can read profiles. |
| `programs/{programId}` | Programme costs, cohort/intake label, payment instructions, application availability, proof/retake policy, exactly five weighted pre-review criteria and a 0–100 soft-review threshold. | Verified accounts may read; staff create and update. Programmes start closed. |
| `applications/{applicationId}` | One applicant's case for one programme, with a stable group ID and related case IDs when the website submission included a second choice. Includes screening scores, the assigned grade-band assessment, funding referral status, workflow stage, recorded programme outcomes, and registration-only access flags. `registrationPathway` tracks the foundation/gateway programme, main specialization and foundations-in-specialization decision; each is pending, confirmed or explicitly not required, with staff identity and timestamp. | Staff create and manage. A verified account claims the invited case and its verified, unclaimed sibling choices atomically; later linked choices remain readable only within the same applicant group. e-Skolo and Rewards Center flags can be enabled only for an enrolled case with an accepted offer and a complete pathway. |
| `applications/{applicationId}/participant/{section}` | Participant declarations: `affordability`, `assessment`, `offer` and `primaryChoice`. `primaryChoice` records the applicant's selected primary programme for a linked application group. | Applicant owns their submission fields; staff manage assessment and offer terms. Applicants may set or update `primaryChoice` only while the shared assessment is submitted and before its result is finalized; Firestore verifies both programme records belong to the same applicant group. |
| `applications/{applicationId}/assessmentReview/{reviewId}` | Private assessment grade draft and staff finalization metadata. | Administrators only. A draft is not copied to the participant assessment record until staff finalize and release the result. |
| `applications/{applicationId}/stageReviews/{reviewId}` | Append-only, stage-specific compliance checks, 0–5 ratings, written evaluation, internal rationale, applicant feedback, reviewer identity and decision. Affordability reviews also snapshot the combined funding award. | Administrators only. The current-stage form preloads the latest review and allows a revised version while the application remains at that stage; saved review documents cannot be edited or deleted. Historical-stage views are read-only. |
| `assessmentSessions/{referenceHash}` | Server-only candidate ticket, assigned assessment, one active attempt, autosaved answers, expiry and review status. The raw reference is not stored; the recoverable reference is AES-GCM encrypted using a key derived from the protected Firestore service-account private key. | Firestore clients have no access. Candidate and staff actions go through the authenticated Vercel assessment API; staff list/review requires an enabled, fully set-up admin account. |
| `assessmentSessions/{referenceHash}/events/{eventId}` | Minimal advisory events such as candidate assessment-tab visibility changes. | Server writes only; authorized staff view the report through the assessment API. |
| `assessmentSessions/{referenceHash}/proctoringData/{eventId}` | Timestamped detector signals and an admin-only text summary. No expiry policy is configured for this metadata. | Server writes only; only authorized staff can view the report through the assessment API. Screenshots and continuous camera, microphone and screen media are not stored or sent to Gemini. |
| `assessmentRateLimits/{key}` | Hashed network address, request count and rate-limit window for assessment access. | Server-only. |
| `applications/{applicationId}/timeline/{eventId}` | Append-only activity trail with actor, action, summary and timestamp. | Applicant and staff can read. Applicants may append only fixed summaries for their own affordability, assessment-booking, retake, primary-programme selection and payment submissions; staff and trusted APIs append other events, including pathway confirmations and registration feature access changes. Clients cannot edit or delete events. |
| `applications/{applicationId}/adminNotes/{noteId}` | Private reviewer notes, including an unsuccessful decision rationale. | Staff-only read and append; applicants cannot read or modify notes. |
| `payments/{paymentId}` | Payment amount, reference, optional private proof path and verification status. | Applicant submits; staff verify or reject. Only verified records reduce the balance. |
| `financialAidRequests/{requestId}` | Applicant aid request and staff decision. | Applicant submits and reads; staff records provisional support at affordability or finalizes the request together with the selected offer. |
| `supportTickets/{ticketId}` | Shared support request from Lisakhanya on the website or the admissions portal, owner, category, page context, admin claim, status, last-reply role/time and optional resolution rating. | Applicants read their own portal tickets; staff read the shared queue. Ticket mutations go through the website support API. |
| `supportTickets/{ticketId}/replies/{replyId}` | Append-only conversation messages with an `authorRole` (`applicant` or `admin`) shared by website follow-up links and portal tickets. | Ticket owner and staff read replies; the support API appends replies and sends email notifications. |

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
`offer` and `enrolled`, with final `unsuccessful` and `forfeited` outcomes. The
admin queue filters by configured programme and stage; stage changes are
available only through guarded, stage-specific actions, not a free-form stage
selector. Each action records its audit event. Screening advances after the
administrator saves the five-criterion review and grade-band assignment and
Zoho accepts the one-time setup email; the email claim then links the account
and all verified, unclaimed programme choices atomically.
An invitation may record either a continuation approval or a waitlist decision.
Both allow the applicant to complete required steps; the waitlist email clearly
states that completing the steps does not guarantee a place. A later invitation
can link a second programme case to the same verified account.

Website submissions with two programme choices are stored as two application
documents so each eventual offer can retain its own programme, eligibility
calculation and fees. The website serializes selected programme names with
commas, and the sync parser matches those names against the programme
catalogue. Both documents share a stable `applicationGroupId` and a bounded,
reciprocal `relatedApplicationIds` list. Before Offer of Study they are grouped
as one case in applicant views and the admin queue: the continuation invitation,
affordability decision, assessment booking/result and application-review
decision advance together. The shared assessment is taken once. When the case
reaches Offer of Study, the group is deliberately split into one offer per
programme choice, with separate eligibility calculations and fee schedules.
Accepting one offer closes the other choice. Offers already issued remain
independent records and are not regrouped.
Accepting one presented offer is an atomic, version-checked API operation: it
records the response, declines any already-presented sibling offer (including
an offer on an unclaimed sibling case), adds timeline events, and marks active
sibling cases `forfeited` / `Accepted another offer`, including a sibling that
has not yet been claimed by the applicant account. Declining an offer updates
only that case so the sibling remains active.

The Registration queue is limited to accepted offers that have entered the
`enrolled` stage. Before either registration-only learner tab can be unlocked,
staff must record the foundation/gateway programme, main specialization, and
foundations-in-specialization decision for that application. A component may
be marked `not-required` only with a reason; this decision is stored with the
reviewing staff UID and timestamp. Firestore rules reject an access unlock
unless the case remains enrolled, its offer is accepted, and all three pathway
components are confirmed or explicitly not required. The current portal records
readiness and unlocks navigation, but does not yet provision an e-Skolo identity,
send an LMS credential email, or perform an SSO handoff; those actions require
the LMS-side provisioning endpoint and identity callback.

The five-criterion
score is calculated using each criterion's configured weight and is compared
with the programme's configurable soft-review threshold for a staff-facing
recommendation. It is advisory, not an automated admission decision; staff
must complete and save all five ratings and assign one of the three entrance
assessment grade bands before sending the invitation. The selected band is
locked when the application leaves screening.

When a participant submits affordability details, the dashboard and application
page show the declaration as received and explain that admissions review is
pending. Admissions can advance only after receiving the declaration and any
case-required proof; the action records private rationale and participant
feedback. The participant is not asked to submit it again while waiting for the
next stage. A programme-price estimate is not a payable balance; payment
submission and fee statements are enabled only after the applicant accepts an
offer.

Each active application stage has a dedicated review form with five stage-
specific compliance checks, five integer ratings from 0–5, and a required
written evaluation. The system blocks approval while a check is marked No or
the mean score is below 3/5; staff may instead record a return/rejection with
their evaluation. Every decision is appended to the stage's review history.
The case workspace shows a programme-filtered, application-ID-ordered list for
the selected stage, followed by only the selected case's stage controls and
evidence. Screening, affordability, assessment, and offer management forms are
not displayed as locked panels on unrelated stages. A saved review is
preloaded and may be revised while the application remains in that stage; once
the stage advances, its historical review is read-only.
Internal rationale and applicant-visible feedback are required and recorded
before the final stage actions; screening invitations, affordability outcomes,
unsuccessful decisions and offer issuance follow the review panel in the
workspace.
An affordability review separately records each requested amount, approved
amount, award type and (for monthly support) support period. Awards may be a
one-off tuition grant, monthly tuition support or a registration discount /
waiver. Tuition and registration caps are enforced independently. These are
provisional awards: they affect no balance until a passing assessment permits
a formal offer. At offer stage, staff must resolve each aid request for that
programme choice. Offer creation re-reads the current application, programme
pricing, assessment result, latest stage review and choice-specific aid awards
in one Firestore transaction; it finalizes those aid decisions with the offer.
The offer snapshots gross and net fees, support breakdown, total payable and a
month-by-month schedule showing tuition due, monthly support and the learner's
amount due. Aid requests for another programme choice are never applied to
this offer.

A rejected programme choice retains its offer-stage position in the applicant
journey, along with its recorded feedback. The rejection notice is choice-
specific, and its `pending`, `sending`, `sent` or `failed` status is recorded
on the application so staff can retry delivery without creating an offer.

Assessment records distinguish `requested`, `scheduled`, `completed` and
`retake-available`. A shared session is owned by one linked application; the
other programme choice references that session and receives the same
human-finalized grade. Staff record a private grade draft and must explicitly
finalize it before the grade aggregate and outcome are disclosed on the
participant records. Each programme controls whether a failed assessment may
be retaken. Offer tuition,
registration fee and monthly installment are snapshotted from the selected
programme record when the offer is issued; staff can set the expiry and terms
but cannot override catalogue pricing in the offer form. The applicant's offer
response does not change those terms. An offer can be issued only during review
after a finalized assessment pass. Acceptance or decline remains applicant
controlled; only an accepted offer can be handed to registration, and the admin
confirmation records that handoff as an atomic stage-and-timeline update.

An unsuccessful decision requires a private internal rationale and separate
participant-visible feedback. It is available during screening, after an
affordability declaration, after a finalized failed assessment when no retake
is configured, and during review after a finalized pass. Declined offers are
shown as closed without changing sibling programme choices; accepted sibling
offers are closed by the version-checked offer-response API.

The admin overview catalogue shows the public website catalogue's programme
availability and deadlines, alongside programme records configured in the
portal. Matching website records are authoritative unless an administrator
sets an explicit portal availability override. Unmatched portal records use
the strict boolean `acceptingApplications` value; malformed legacy values do
not appear open.

## Entrance assessment sessions

- Staff assign one of the three grade-band papers before access approval. After
  an appointment is confirmed, the portal calls the website API to issue the
  ticket; the API emails appointment details, an eight-character reference and
  an embedded QR code. Ticket re-sends reuse the same scheduled attempt and
  do not create parallel attempts.
- The candidate app is static and separate from the applicant portal. Its
  session API stores only a hash for reference lookup and an authenticated
  encrypted copy for ticket re-send. Starting requires the booked time window;
  the server sets a 90-minute deadline and issues a separate attempt token.
  That token is retained only in the browser's session storage and required
  for resuming, saving, monitoring events and submitting the started attempt.
  A resumed attempt must reacquire camera, microphone and entire-screen
  permissions before monitoring continues; resuming does not reset its timer.
- Responses autosave to the server. After the deadline, new answer payloads
  are ignored and only the last saved responses can be submitted. Objective
  answer-key scoring is a staff-facing aid; written work and outcomes require
  human review. Draft marks stay private until an administrator finalizes and
  releases a result.
- Candidate files contain no answer keys. The senior final prompt is rendered
  in the candidate app because its source PDF page also starts the confidential
  scoring guide. On-device face/person/phone checks send only bounded alert
  types and timestamps; no screenshots or raw media are stored. Three
  qualifying alerts end the attempt for human integrity review, not automatic
  failure. Tab-visibility events remain advisory and separate from those
  proctoring signals.

## Queries used by the client

- Staff subscribe to all documents in `applications`, `payments`,
  `supportTickets` and `financialAidRequests`.
- Applicants query `applications` by their assigned `applicantUid` only after
  their one-time invitation is claimed; their payment, ticket and aid queries
  filter by `applicantUid`.
- Staff can filter applicant lists and case management by the cohort stored on
  the programme; cohort labels are configured on programme records.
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

The portal notification bell derives recent application, support, payment and
funding updates from the signed-in user's live-authorized records. It also
includes local confirmations for in-app actions. It does not duplicate
operational records in a second collection; notification read markers are
stored per user and browser, not synchronized across devices.

## Invitations and website integration

- Staff use **Sync website applications** in Applicants to import new rows and
  refresh spreadsheet-derived applicant details. Existing workflow decisions
  and participant progress are retained on refresh. Each selected programme is
  its own application case, and the same reference produces stable linked IDs
  across repeated syncs.
- Once the five-aspect review and assessment assignment are saved, staff use
  **Approve & email setup link**. The authenticated website API validates the
  case, creates the one-time invitation, updates the application and delivers
  the setup link through Zoho SMTP as `programs.team@azania-paragon.institute`.
  This server-owned write path avoids client batch-permission failures while
  retaining checks for administrator role, review completeness, assessment
  assignment, case stage, email ownership and resend eligibility.
- Staff may instead choose **Waitlist & email setup link**, which records the
  waitlist decision and gives the applicant a setup link to complete the
  remaining steps. **Mark application unsuccessful** requires a private,
  staff-only rationale.
- Before an applicant claims access, staff can resend an activation link from
  the application case. The portal revokes the previously sent invitation and
  issues a new 72-hour, one-time link while preserving the original approved
  or waitlisted decision. The API validates the revoked predecessor and current
  unclaimed case before sending; the resend is appended to the case timeline.
- The invite page lets the applicant set a password or use Google sign-in.
  Email verification is required; the invitation and application claim are
  committed together, and a participant profile is created only when needed.
  The link cannot be used a second time. A subsequent invitation can safely
  attach another case to the same verified profile.
- Financial-aid interest begins on the website in the
  `financial-aid-apply` tab. Staff can forward an application only after an
  affordability declaration and programme-required proof are present. The
  forwarding API updates the existing row by Application ID, or appends one if
  needed, and preserves foundation-owned review columns. It records the
  referral on linked cases and in their timelines for idempotent auditability.
- Applicant offer responses go through a Firebase-authenticated API that uses
  Firestore update-time preconditions, so concurrent accepts cannot silently
  leave two linked choices active.
- Applicant profile edits go through the authenticated admissions profile API.
  It restricts writes to the signed-in applicant's profile summary, Drive
  picture reference and HTTPS LinkedIn/GitHub/Facebook URLs; Firestore rules
  enforce the same editable-field and social-domain constraints.
- The website Vercel project needs `ZOHO_SMTP_PASSWORD` (already configured),
  `SPREADSHEET_ID`, and its existing Google service-account variables.
  Optional mail/URL overrides are `ZOHO_SMTP_HOST`, `ZOHO_SMTP_PORT` and
  `PORTAL_URL`. Defaults target `smtp.zoho.com:465` and the Firebase Hosting
  portal. The Firebase Hosting origin must remain in the API CORS allowlist if
  a different production portal domain is configured.
- The portal build is hosted on Firebase Hosting. Deploy the site API changes
  with the website's Vercel project and deploy Firestore/Storage rules with the
  portal's Firebase project.
- The standalone candidate app lives in `assessment-platform/`. Its separate
  Firebase Hosting config targets `azania-paragon-assessments`; the production
  web.app URL is `https://azania-paragon-assessments.web.app`. The
  `test.azania-paragon.institute` custom domain must be configured separately
  and is not required for the web.app URL.
- Deploy the website API change to Vercel before publishing the assessment
  client. The Vercel project must retain its `SUPPORT_FIRESTORE_SERVICE_ACCOUNT_*`
  credentials with Firestore access and its configured `ZOHO_SMTP_PASSWORD`.
  The candidate API URL is the website Vercel project's
  `/api/admissions/assessment-sessions`; CORS permits the planned test domain
  and localhost development origins.
- Payment-provider checkout remains intentionally unconfigured.

## Provisioning still required

- Enable Google and Email/Password providers and authorized domains in Firebase
  Authentication.
- Configure the website Vercel Drive OAuth credentials and existing admissions
  parent-folder ID before applicant document/profile-picture uploads. The file
  API provisions the private portal subfolder automatically on first use;
  Firebase Storage is not part of this upload path.
- Create the initial staff allowlist document through Firebase Console or a
  trusted Admin SDK service.
- Confirm production Firebase Auth authorized domains include the portal
  domain and configure its email-verification template.
- Configure Zoho's SMTP password on the website Vercel project for every
  environment where invitation delivery is needed.
- Deploy the admissions website API update to Vercel, create the separate
  assessment Hosting site, configure the test subdomain and deploy the
  candidate app before issuing real assessment tickets.
- Select and integrate a payment provider later; payment submissions currently
  remain manual records verified by staff.
