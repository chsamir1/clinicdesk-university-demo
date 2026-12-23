# UI audit, 5 Dec 2026

Every screen (56 screens, including dialogs, menus and error states) was opened at 12 viewport sizes and checked automatically, then reviewed by eye.

## Sizes

320×640, 360×780, 390×844, 600×960, 740×360 (phone held sideways), 768×1024, 912×1368, 1024×768, 1180×820, 1280×800, 1440×900 and 1920×1080. Phone and tablet sizes ran with touch input.

## Checks on every screen and size

- Sideways scrolling, and anything sticking out of the screen
- Buttons, links and fields that overlap each other
- Text that overlaps other text or is cut off by its box
- Controls hidden under the fixed bottom bars (tab bar, booking bar) or the header
- Tap targets under 24 px (error) or under 44 px (warning) on touch screens
- Text under 12 px
- Broken, stretched or unlabelled images
- Script errors in the console
- axe-core accessibility rules (WCAG 2.2 AA and best practice) at 360, 768, 1024 and 1280 px

## What was fixed

| Problem | Where | Fix |
|---|---|---|
| Password field squeezed to 34 px wide, label and hint on top of each other | Staff: new password, first sign-in (768–912 px) | Hint beside the field only when the field itself is wide (container query) |
| Footer links hidden under the booking bar and the tab bar | Booking steps, every public page on phones | Footer gets bottom space for the fixed bars |
| "Move to …" button pushed the page sideways | Admin: move booking (320–360 px) | Long buttons wrap |
| Email sticking out of its row | Admin: patient detail (320 px) | Long values wrap; label column narrower on phones |
| "Inactive" stamp on top of the specialty text | Admin: doctors list (320 px) | Stamp sits next to the doctor's name |
| Tables squashed into tall, narrow columns | Bookings, patients, notifications, accounts, audit log, day sheet (phones) | Rows become labelled cards under 640 px |
| Clinic name running into the illustration | Home hero (320 px) | Smaller heading and art on very narrow phones |
| Date controls breaking over two lines | Doctor day sheet (320 px) | Previous, date and next stay together |
| Long menus could not be scrolled to the end | Admin and public phone menus (phone sideways) | Menus scroll inside themselves |
| Hamburger menu on 1024–1279 px screens | Admin and doctor panels | Sidebar now shows from 1024 px |
| Time slots hidden off to the side | Admin new booking, move booking; My bookings move | Time slots wrap |
| Status stamps at 11 px | Everywhere | 12 px |
| Small buttons 38 px tall on touch screens | Admin and doctor panels | 44 px on touch screens |
| Icon-only buttons with no name | Search and log out in the panel top bar | Names added |
| Accessible names not matching visible text | Logo link, day chips, search button | Names now contain the visible text |
| Missing page landmarks | Staff sign-in pages | Main content in `<main>`, side panel in `<aside>` |
| Scroll areas not reachable by keyboard | Tables and the day sheet ribbon | Focusable, with a label |
| Heading levels skipping | Waitlist offer on a full day | Correct heading level |

## Result after the fixes

634 page views, 0 errors. Remaining warnings are by design: 12 px tab-bar labels and stamps, the visually hidden table headers on phone cards, and the 40 px close button on the sample-data notice.

The audit script lives outside the repo; the flows match `web/e2e`. Lint, API tests (102), Playwright tests (5), the colour-token check and the bundle budget all pass after the changes.
