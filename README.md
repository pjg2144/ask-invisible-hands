# Ask Invisible Hands

Prototype web app for the **Invisible Hands, Essential Homes** campaign (Bengaluru).
Chat-first (Claude via a Netlify Function), bilingual English / Kannada, agreement builder with bilingual print, e-Shram guide, share and help pages. No accounts, no database.

## Files
- `index.html`, `styles.css`, `app.js` — the app (no build step)
- `i18n.js` — all text in English and Kannada (Kannada is a draft: get it reviewed)
- `netlify/functions/chat.js` — server function that calls the Claude API
- `netlify.toml` — Netlify settings
- `assets/` — `icon.svg`; add the campaign hands image as `assets/hands.png` (optional)

## Deploy (GitHub + Netlify)
1. Create a new GitHub repository (e.g. `ask-invisible-hands`) and upload all these files, keeping the folder structure.
2. In Netlify: **Add new site → Import an existing project → GitHub →** pick the repo. Leave build settings empty (publish directory `.`).
3. In Netlify: **Site configuration → Environment variables → Add**:
   - `ANTHROPIC_API_KEY` = your Claude API key (the same kind Maia uses)
   - optional `ANTHROPIC_MODEL` = the model id you want (default `claude-haiku-5-5`)
4. **Deploys → Trigger deploy**. Optional: **Site configuration → Change site name** to `ask-invisible-hands`.

## Test without the AI
Open the site with `?mock=1` (e.g. `https://ask-invisible-hands.netlify.app/?mock=1`) to use canned answers.
Add `?welcome` to see the welcome screen again; `?lang=kn` opens in Kannada, `?lang=hi` in Hindi.
