# Entrance assessment platform

New attempts use a sequential, one-question-per-screen flow. The API stores a navigation version and current question; sessions already in progress without that version continue using the original screen and retain their existing answer map.

Question PDFs are generated from the source papers with `scripts/generate-question-assets.py`. Install its Python dependency and pass the server repository's prompt-data output path:

```powershell
python -m pip install -r scripts/requirements.txt
python scripts/generate-question-assets.py --questions-output ..\..\azania-paragon-website\lib\assessmentQuestions.json
```

The admin portal requests advisory written-response scores from the admissions API, which calls Google Gemini server-side after verifying the administrator's identity. Configure `GEMINI_API_KEY` as a Vercel secret for the admissions API; never expose it as a `VITE_` variable. The API sends only the grade band, question text, figure context, and de-identified written responses. The candidate consent screen discloses that processing. Admins must review and approve every written-response score and independently choose the final pass/fail outcome.
