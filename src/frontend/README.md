# MeetFlow frontend

React + TypeScript + Vite, Tailwind CSS v4, Radix Themes and Phosphor icons.

## Run locally

From src/frontend:

    npm ci
    npm run dev

Open http://localhost:5173. Start the Nest backend separately from src/backend.
Configure backend APP_ORIGIN=http://localhost:5173 and NODE_ENV=development for
local HTTP cookies. Database migrations must already be applied.
Copy .env.example to .env.local only if the API URL needs changing.
Never put backend secrets into VITE_ variables.

The Vite server uses strictPort: stop any other service on 5173 instead of
letting the frontend silently change origin. Use localhost consistently, not
127.0.0.1, for the frontend and API.

## Available functionality

- Register, sign in, restore session, account details and sign out.
- Create rooms, list/search owned rooms, view room details, rename and copy code.
- Missing/foreign rooms have the same not-found state.
- Create and rename forms preserve input on failure. Failed logout is retryable.
- Access tokens stay in memory; refresh uses HttpOnly cookies. Refresh is
  serialized across tabs through Web Locks and BroadcastChannel.
- Deployment must keep API and frontend same-site for SameSite=Lax cookies.
  Production cookies require HTTPS.

## Meeting preview

After signing in choose Meeting preview. Try sample code HELLO, simulated
prejoin controls, a paginated 12-person sample call, people/chat panels,
sample screen share, host/participant roles, leave/end and scenario states.
No media permission is requested and no meeting/media API is called.
Chat messages are temporary. Preview data never enters the real room database.

Start/join, deletion, scheduling and settings on real pages are Coming soon.
Creating a room does not start a meeting. No backend endpoints were added.

## Checks

    npm run typecheck
    npm run lint
    npm test
    npm run build

For manual browser QA use 375px, 768px and 1440px widths. Verify keyboard focus,
dialog closing/focus return, long room names/codes, empty/error/retry states,
account A/B isolation, reload session restoration, parallel tab refresh,
logout, expired sessions and offline errors. Verify preview is always labeled.

Vite output is static. Configure deployment to return index.html for client
routes, and set VITE_API_BASE_URL at build time.

## Styling

Tailwind handles layout/responsive utilities. Radix owns component styling.
Shared visual tokens live in styles.css. Additional CSS covers the meeting
stage, sample visuals and component integration. No remote fonts or media.

## Studio redesign

The workspace now uses horizontal navigation, emerald/jade accents, and a
responsive room-card grid. Room initials and decorative color are derived from
the existing ID; no backend fields were added. Account/login use the same theme.

Meeting preview defaults to Focus with a pinned sample participant. Select a
person to pin them, or switch to Gallery (9 per page desktop, 4 mobile).
Sample screen sharing takes the main stage. Layout changes preserve local
mic/camera/chat state. People always lists all sample participants.

Room settings, scheduling and deletion are grouped under More actions and
remain explicitly Coming soon.

Automated verification covers navigation, pinning/layout changes, mobile
gallery pagination and existing auth/room flows. Browser visual QA and desktop/
mobile screenshots could not be produced because no browser surface was
available in the execution session; the manual QA checklist above remains
applicable.

## Real session management

Start/Join now open /meetings/:id with database participants, host transfer,
Leave and End. These pages never display simulated videos. Meeting preview
remains separate. Closing a tab/logout is not a Leave command yet.
See ../../docs/Meetings.md for lifecycle and host policies.
