# Entrance assessment platform

New attempts use a sequential, one-question-per-screen flow. The API stores a navigation version and current question; sessions already in progress without that version continue using the original screen and retain their existing answer map. Candidate questions are delivered as structured prompt, figure-context, and answer-choice data by the admissions API; the assessment UI does not embed question PDFs.

The initial assessment bundle is kept small. Proctoring code and its on-device detection model are loaded in the setup screen while the candidate reviews instructions and grants permissions; the assessment timer still begins only after the secure start action. The proctoring model uses the lite MobileNet variant to reduce load on ordinary devices.

Deploy the admissions API before publishing the assessment client so the structured question response is available:

```powershell
# Run from this assessment-platform directory.
Set-Location ..\..\azania-paragon-website
npx vercel deploy --prod
Set-Location ..\myapi-mern\assessment-platform
npm run build
npx firebase-tools@latest deploy --only hosting --project azania2025-2y45g8
```

The admin portal requests advisory written-response scores from the admissions API, which calls Google Gemini server-side after verifying the administrator's identity. Configure `GEMINI_API_KEY` as a Vercel secret for the admissions API; never expose it as a `VITE_` variable. The API sends only the grade band, question text, figure context, and de-identified written responses. The candidate consent screen discloses that processing. Admins must review and approve every written-response score and independently choose the final pass/fail outcome.
