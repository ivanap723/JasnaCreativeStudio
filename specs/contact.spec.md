## Handoff Spec: Contact (`pages/site/contact.html`)

### Overview
Contact form (name, e-mail, message) plus the studio's address, e-mail and Instagram at the bottom center. Submit sends the message to the server (`POST /api/contact`), which e-mails it to the shop owner (`ORDER_NOTIFY_EMAIL`, green logo layout, Reply goes to the visitor). The e-mail is also written to the e-mail log and shown on the admin page "E-mailovi upita".

### Layout
- Intro sentence in `.text-highlight`: "Ako imaš bilo kakve upite, slobodno nam piši!"
- Single column form, max width 500px, gap `--space-md`.
- `<footer class="contact-info">`: centered, pushed to the bottom of the page (the body is a flex column). Lines: "Adresa: Ulica 123, Zrenjanin" and "Email adresa: jasnacreativestudio@email.com" (a `mailto:` link) and "Instagram: @creative_studio_jasna" (opens https://www.instagram.com/creative_studio_jasna/ in a new tab). Address and e-mail are placeholders. Beside the form, in `<main>` (a centered flex row `.contact-layout` that stacks on narrow screens), an `<iframe class="instagram-preview">` shows Instagram's own profile embed (`instagram.com/creative_studio_jasna/embed/`): up to 400px wide, 520px tall, lazy-loaded. Not documented by Instagram for profiles, so it may stop working; the footer link stays as fallback.

### Design Tokens Used
`--color-surface`, `--color-border`, `--color-accent`, `--radius`, `--font-size-highlight`.

### Components
| Component | Props | Notes |
|-----------|-------|-------|
| Text input | `name`, required | Label "Upiši svoje ime:"; same check as the other forms: first and last name (two words, each with a letter) |
| Email input | `email`, required | Label "Upiši svoj email:"; must look like name@domain.xx (same check as the other forms) |
| Textarea | `message`, 5 rows, required | Label "Tekst poruke" |
| Send button | submit | "Pošalji mejl" |
| Status line | `role="status"` | Announces result to screen readers |

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| Form | Invalid submit | Browser message: "Upišite ime i prezime." or "Upišite ispravan email." (checks in `js/shared/validation.js`); the server checks name, e-mail and a non-empty message (max 2000 characters) again |
| Form | Valid submit | Button disabled while sending; then the form resets and the green pop-up "Hvala! Javićemo vam se uskoro." shows |
| Form | Sending | Button disabled, "Šaljem poruku…" shown |
| Form | Error | Red pop-up (e-mail could not be sent, server unreachable, or more than 5 messages in 10 minutes from one visitor); the typed text stays in the form |

### Responsive Behavior
Form shrinks to full width on mobile.

### Edge Cases
- Long messages: textarea scrolls. Add a character limit (e.g. 2000) when the backend exists.
- Spam: add honeypot or captcha with the backend.
- Studio address, e-mail, phone and map are placeholders or missing. Provide the real ones.

### Accessibility Notes
Each input is wrapped in a `<label>`. Status message uses `role="status"`.
