# LocalRedact-XYZ

> Free, private, 100% client-side PDF redaction — nothing leaves your device.

---

## What It Is

LocalRedact-XYZ is a browser-based tool that lets you permanently black out sensitive information from any PDF file. Draw redaction boxes over content you want removed, then download a clean, flattened PDF. No server. No account. No trace.

---

## Features

- 🔒 **100% local** — all processing happens in your browser
- ✏️ **Draw redactions** — click and drag to place black boxes
- 📄 **Multi-page support** — navigate and redact across all pages
- ↩️ **Undo / Clear** — remove individual or all redactions per page
- 👁️ **Page thumbnails** — sidebar preview with redaction count badges
- ⬇️ **Secure export** — permanently burned into the PDF structure, not just overlaid
- 📱 **Fully responsive** — works on desktop, tablet, and mobile

---

## Getting Started

No installation. No build step.

```
1. Download the three files
2. Place them in the same folder
3. Open index.html in any modern browser
```

That's it.

---

## File Structure

```
localredact-xyz/
├── index.html     — markup, modals, ad slots, schema
├── style.css      — design system, layout, responsive breakpoints
└── app.js         — PDF engine, redaction logic, coordinate mapping
```

---

## How to Use

1. **Upload** — drop a PDF onto the upload area or click to browse
2. **Draw** — click and drag on the page to place a redaction box
3. **Navigate** — use the sidebar or arrow buttons to move between pages
4. **Adjust** — use Undo (or `Ctrl+Z`) to remove the last box, or Clear Page to remove all on the current page
5. **Export** — click **Apply Redactions & Export**
6. **Download** — click **Secure Download** in the confirmation modal

---

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `→` / `PageDown` | Next page |
| `←` / `PageUp` | Previous page |
| `Ctrl+Z` / `Cmd+Z` | Undo last redaction |
| `Escape` | Close open modal |

---

## Tech Stack

| Library | Purpose |
|---|---|
| [PDF.js 3.11.174](https://mozilla.github.io/pdf.js/) | Renders PDF pages to canvas |
| [pdf-lib 1.17.1](https://pdf-lib.js.org/) | Writes permanent black rectangles into PDF structure |

Both loaded via CDN. No frameworks. No build tools. Vanilla HTML, CSS, and JavaScript only.

---

## Ad Slots (Adsterra Ready)

Two placeholder slots are pre-built into the layout:

- `#adSlotTop` — below the hero header
- `#adSlotBottom` — above the footer

To activate, replace the `<span class="ad-slot__label">` inside each slot with your Adsterra script tag, then delete the `.ad-slot::after` rule in `style.css`.

---

## Browser Support

Any modern browser with JavaScript enabled.
Chrome, Firefox, Safari, and Edge are all supported.

---

## Privacy

- No data is collected
- No files are uploaded anywhere
- No analytics or tracking
- Everything runs entirely on your device

---

## License

MIT — free to use, modify, and distribute.

---

*Built with PDF.js and pdf-lib. Designed for privacy.*
