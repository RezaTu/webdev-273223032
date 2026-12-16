# UI checklist

<!-- Exercise 4 hands this in. Tick an item only when you have checked it, and replace
     the "how I checked" line with what you actually did. An unticked box is not a
     failure: it is a gap you then write into READINESS.md. A ticked box you cannot
     demonstrate at the defence is worse than an unticked one. -->

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: `src/public/styles.css` starts with design tokens (`--space-1`…`--space-6`, `--text-sm`…`--text-xl`, one palette); `grep -nE '[0-9]+px' src/public/styles.css` finds pixel values only in borders and outlines; every margin, padding, gap and font size uses a token.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: opened `/sessions` and `/groups/1` in headless Chrome at 380, 768 and 1280 px and compared `document.documentElement.scrollWidth` with the window width: no horizontal overflow at any width ([380 px screenshot](ui/group-380px.png)).
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: the loading state shows skeleton cards with the same height as a session card (`.skeleton` and `.item` share `min-height: 5.5rem`), so the list replaces them without pushing the page down; there are no images.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: throttled `/api/sessions` by 4 s and reloaded `/sessions`: two skeleton cards and a screen-reader status appear at once ([screenshot](ui/sessions-loading.png)). On the live site, with the data requests held for 6 s, the same placeholders showed ([live screenshot](ui/sessions-loading-live.jpg)).
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: signed in as an account with no groups: `/sessions` says there are no upcoming sessions, explains why, and links to Browse study groups ([screenshot](ui/sessions-empty.png)).
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: made `/api/sessions` fail (network disconnected) and reloaded: "Your sessions could not be loaded", one readable sentence and a Try again button, no JSON ([screenshot](ui/sessions-error.png)). On the live site, with the data requests failing, the page said "The server could not be reached. Check your connection and try again.", and Try again recovered once the requests worked ([live screenshot](ui/sessions-error-live.jpg)).
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: joined a group on `/groups` and scheduled a session on `/groups/1`: a green status line ("You joined …", "Scheduled …") appears and the list updates without a reload.

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: drove headless Chrome with the keyboard only (a Playwright script pressing Tab and Enter): typed email and password on `/login` and pressed Enter, landed on `/sessions`; tabbed to "Study groups", Enter; tabbed to the first Join group button, Enter, and saw "You joined Web Development Lab Buddies."; tabbed to Sign out (focus outline visible, `outline-style: solid`), Enter, and was back on `/login`.
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: `:focus-visible { outline: 3px solid var(--focus) }` in `styles.css`, never switched off; tabbing through `/groups/1` shows the ring on every control.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: computed with the WCAG 2.1 relative-luminance formula (small Node script) for every text/background pair in the tokens: body text 14.7:1, muted text 7.6:1 (6.9:1 on the page background), white on the accent button 6.7:1, error text 5.9:1, success 6.8:1, the AI-suggestion badge 8.8:1.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: every `<input>`, `<select>` and `<textarea>` in `src/views/*.html` has a `<label for>` with a matching id (checked with grep), placeholders are only extra hints.
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: `test/app.test.js` "the three screens are served…" asserts `<html lang="en">` and the title of each screen; the group page sets its title to the group name once loaded.
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: buttons, inputs and header links have `min-height: 2.875rem` (46 px) or `2.75rem` (44 px) in `styles.css`.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: delayed the suggestion endpoint by 3 s and pressed Suggest agenda: the button turns into a disabled "Thinking…" and a status line says the model can take a few seconds ([screenshot](ui/model-thinking.png)).
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: with no `GEMINI_API_KEY` set, Suggest agenda shows "AI suggestion unavailable—enter session details manually" and the session form below still saves ([screenshot](ui/model-failed.png)).
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: a filled-in suggestion shows the badge "AI suggestion: check and edit before saving" above the session form, and nothing is saved until the owner presses Save session. On the live site (2026-12-15, 23:18 UTC, key set in Render) Suggest agenda on "Web Development Lab Buddies" filled in "WD330 Pair Programming Session" and three agenda lines under that badge ([screenshot](ui/model-live-suggestion.jpg)).

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: no dark mode for now. The pages set `color-scheme: light`, so the browser does not half-darken form controls; the palette is in tokens, so a dark theme is one `@media (prefers-color-scheme: dark)` block later. Listed as a gap in READINESS.md.
  - how I checked: opened the pages with the OS in dark mode: they stay fully light and readable.

## Evidence

<!-- Screenshots of at least the four states of one screen, and of the model feature
     thinking and failing. A link to them is enough; they do not have to be in the repo. -->

| State | Screenshot |
| --- | --- |
| Loading (`/sessions`) | ![the loading state](ui/sessions-loading.png) |
| Content (`/sessions`) | ![the content state](ui/sessions-content.png) |
| Empty (`/sessions`) | ![the empty state](ui/sessions-empty.png) |
| Error (`/sessions`) | ![the error state](ui/sessions-error.png) |
| Model thinking (`/groups/1`) | ![the model thinking](ui/model-thinking.png) |
| Model failed, fallback (`/groups/1`) | ![the model failing](ui/model-failed.png) |
| Groups screen | ![the groups screen](ui/groups.png) |
| Group page as owner | ![the group page](ui/group-owner.png) |
| Group page at 380 px | ![the group page on a phone](ui/group-380px.png) |
| Sign in | ![the sign-in page](ui/login.png) |
| Model suggestion, live (`/groups/3` on Render) | ![a real suggestion on the live site](ui/model-live-suggestion.jpg) |
| Sign in with Google button, live (`/login` on Render) | ![the live sign-in page with Google](ui/login-google-live.jpg) |
| Loading, live (`/sessions` on Render) | ![the live loading state](ui/sessions-loading-live.jpg) |
| Error, live (`/sessions` on Render) | ![the live error state](ui/sessions-error-live.jpg) |

Screenshots taken from the app running locally (in-memory database, seeded accounts) in headless Chrome, except the four marked live, taken on the Render deployment on 2026-12-15 and 2026-12-16 (the signed-in address in the header is covered).
