# Christmas Newsletter (2026)

A personal, publicly shareable Christmas Newsletter hosted on **GitHub Pages**, paired with a zero-dependency local **Newsletter Studio** for uploading photos, writing monthly stories, and publishing updates in one click.

## Quick Start

1. **Launch the Studio** by double-clicking or running:
   ```bash
   /Users/timjefferis/Documents/Scripts/christmas_newsletter.command
   ```
   This opens the local Studio editor in your browser at `http://127.0.0.1:8765/`.

2. **Add your stories & photos**:
   - Edit the newsletter title, intro letter, sign-off, and each month's headline, location tag, and story right in the browser (changes auto-save to `data/newsletter.json`).
   - **Drag & drop** (or click to browse) photos into any month — or drop photos directly into `photos/01-january/` through `photos/12-december/` (and `photos/hero/` for a cover photo) and click **Sync Folders**.
   - iPhone `.heic` photos and oversized camera images are automatically converted/resized (max 1800px) using macOS `sips` so your live site loads fast for friends and family.

3. **Preview & Publish**:
   - Toggle **Visitor Preview** to see the exact read-only view your recipients will get.
   - Click **Publish to GitHub** in the top Studio bar to commit and push everything to GitHub Pages.
   - Click **Copy Share Link** to send the public URL to friends and family.

## Project Structure

```text
christmas-newsletter/
├── index.html          # Public newsletter & local studio UI
├── styles.css          # Warm Classic Editorial styling + print/PDF support
├── app.js              # Visitor viewer, lightbox, snowfall & local studio logic
├── studio.py           # Local Python 3 server (uploads, sips optimization, git push)
├── data/
│   └── newsletter.json # All newsletter copy and photo references
└── photos/
    ├── hero/           # Optional cover photo
    └── 01-january/ ... 12-december/
```
