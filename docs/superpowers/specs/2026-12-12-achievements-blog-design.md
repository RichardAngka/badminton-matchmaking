# Achievements blog — design

Date: 2026-12-12

## Why

PB SOR wants a public record of its tournament results. It has two readers:

- **Sponsors**: proof that the club wins and that their name is seen next to the wins.
- **Prospective members**: a club that is active and winning, and that they want to join.

The reference is PXDL's post on the 2026 Padel Festival at Sun Plaza Medan
(https://pxdl.pro/blog/pxdl-padel-festival-2026-sun-plaza-medan). It has a date, a headline,
a lead line and a short intro. Then comes a results list of lines like
`🏆 Champion – Category: Name / Name`, followed by a few paragraphs, a sign-off and a
join-the-community call to action.

Posts will mostly travel as **links shared in WhatsApp chats** with sponsors and prospects,
so a link preview showing the cover photo and headline is part of the feature, not polish.

## Goals

- A public `/blog` list and a `/blog/<slug>` post page on pbsor.org, in the landing's existing visual style.
- An admin-only editor at `/admin`, where the user can create, edit, publish, unpublish and delete posts.
  It is Notion-style: type, `/` for blocks, drag photos in.
- Every post page ends with the sponsor logos and a call to action for new members.
- A shared `pbsor.org/blog/<slug>` link previews with the post's title, a one-line summary and its cover photo.
- The matchmaking tool that lives at `/admin` today moves to `match.pbsor.org` **and**
  `pbsor.org/match`. Old `/admin/...` matchmaking links keep working by redirecting.

## Non-goals

- Results that are structured or linked to the roster. Results are free text in the body, because
  players sometimes partner with people from other clubs.
- Video hosting. A YouTube or Instagram link in the text is enough.
- Comments, likes, tags, categories, search, multiple authors or authorship credit.
- Scheduled publishing and revision history.
- Changes to how sparring is routed.

## Anti-goals (failures even if it "works")

- A visitor reading a post downloads the editor library. It is heavy and belongs on `/admin` only.
- A shared link previews as a generic "PB SOR" card with no photo.
- Someone who is not an admin can write or delete posts. Signup is open, and captains have accounts.
- Any existing matchmaking URL (bookmarks, links in the WhatsApp group) breaks with no redirect.

## Constraints (from the project today)

- Vite + React 18 SPA, react-router 7, TanStack Query, Tailwind 4 with shadcn `components.json`,
  deployed on Vercel. `vercel.json` rewrites everything to `/index.html`.
- Supabase holds the data, the auth and a public `players` storage bucket. Its client is `src/supabase.ts`
  and can be `null` when the env vars are missing; callers check for that.
- `src/main.tsx` picks the app by host and path. Sparring takes the `sparring.*` host or `/sparring`.
  `/admin` is the matchmaking `App` under `AuthGate`. Everything else is `SecretLanding`.
  Unknown public paths are redirected to `/` before render, and `PUBLIC_PATHS = ['/', '/rank']`.
- `AuthGate` treats `user_metadata.role === 'admin'` as the admin. It shows the tool read-only to
  visitors who are signed out. Captains are mapped by email.
- Sponsor logos are in the `SPONSORS` const in `SecretLanding.tsx`, with files in `public/sponsors/`.
- **Security:** `user_metadata` can be changed by its own user through `supabase.auth.updateUser`,
  and anyone can register. So database and storage rules for posts **must not** trust
  `user_metadata.role`. They check `app_metadata.role = 'admin'` instead. It is set once per admin in
  SQL (`raw_app_meta_data`), and the client can't change it.

## Approaches considered

- **A. BlockNote editor (chosen).** A Notion-style block editor with a `/` menu and built-in image
  upload. It needs almost no toolbar or upload code of our own. The cost is a heavy bundle, so the
  editor is lazy-loaded on `/admin` only.
- **B. Tiptap editor.** Lighter and more flexible, but the toolbar and photo upload would be
  written by hand. That's more code to maintain, with no benefit for posts this simple.
- **C. Markdown textarea with a live preview.** Almost no code, but whoever writes the posts has to
  know markdown. That's awkward if a committee member takes over writing.
- Hosted CMS services (Sanity, Decap) were dropped. They need their own login and site, and the user
  wants editing at `/admin`.

The user picked **A**.

## Design

### Data

A new table, `posts`, is added to `supabase-schema.sql` in the same style as the others:

| column | type | notes |
|---|---|---|
| `id` | uuid pk | `gen_random_uuid()` |
| `slug` | text unique not null | URL part. Generated from the title on the first save and editable afterwards |
| `title` | text not null | |
| `summary` | text | One line. Used under the title, in list cards and as the link-preview description |
| `cover_url` | text | Public URL in the `blog` bucket. Hero image and link-preview image |
| `event_date` | date | Date shown on the post and used to sort the list (newest first) |
| `content` | jsonb | BlockNote document, kept so the post can be edited again |
| `html` | text | Plain HTML generated from `content` when saved. The public page renders this |
| `published` | boolean default false | Drafts are visible only to admins |
| `created_at`, `updated_at` | timestamptz | |

RLS:
- Anyone may select rows where `published`. Admins may select all rows.
- Only admins may insert, update or delete. The admin check is
  `(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'`.

Storage: a new public bucket, `blog`. Only admins may insert into it, using the same JWT check.
Old images are not cleaned up. That matches the existing `players` bucket note.

The schema file also gets a one-time SQL snippet that gives the existing admin account(s) the
admin role in `app_metadata`.

### Public pages (`SecretLanding` family)

- `/blog`: a list of published posts, newest `event_date` first. Each card shows the cover, date,
  title and summary.
- `/blog/<slug>`: cover, date, title, summary, then the post `html`, styled with our own CSS for
  headings, paragraphs, images and lists. After that come the sponsor logos (reusing `SPONSORS`)
  and a short call to join the club, which links to the club Instagram the landing already uses.
  An unknown or unpublished slug shows a short "not found" message with a link back to `/blog`.
- The landing home page gets an "Achievements" section with the latest 3 posts and a link to
  `/blog`. The nav and footer get a "Blog" link.
- `main.tsx`: `/blog` and `/blog/<anything>` become public paths, so they aren't redirected to `/`.
- The public pages must not import BlockNote. They render the stored `html` only.

### Link previews

Messaging apps don't run JavaScript, so the post's meta tags have to be in the HTML that the server
sends. A Vercel function (or Edge Middleware) handles requests for `/blog/<slug>` like this:

1. It fetches that post's published row from Supabase over REST, using the publishable key.
2. It returns the built `index.html` with `og:title`, `og:description`, `og:image`, `og:url`,
   `twitter:card=summary_large_image` and `<title>` filled in.
3. If the post is unknown or the fetch fails, it returns the plain `index.html`. It never returns an error page.

`/blog` and every other path keep using the existing rewrite to `index.html`.

### Admin (`/admin`)

- The blog admin uses `AuthGate` (with login at `/admin/login`) but is **admin-only**. A visitor who
  is signed in but not an admin, or who is signed out, sees the login. There's no read-only view.
  The blog admin decides who is an admin from `app_metadata.role`, matching the database rules.
  `AuthGate`'s existing `user_metadata` check for matchmaking and sparring stays as it is, because
  changing it is out of scope. *(My call.)* That older check is a separate, pre-existing weakness: any
  account that signs up can give itself `user_metadata.role`. It's recorded here and not fixed by this work.
- The SQL snippet that grants the admin role names each admin by email (as a placeholder the user
  fills in). It never copies the current `user_metadata.role`, since anyone can set that.
- `/admin`: a list of all posts with draft/published state and date, plus a "New post" button.
- `/admin/posts/<id>`: fields for title, slug, summary, event date and cover image, then the
  BlockNote editor and the actions Save, Publish/Unpublish, Delete (with a confirmation) and
  "View post" for published posts.
- Every image (cover and in-post) is shrunk in the browser before upload: a native canvas resizes
  the longest side to about 1600 px and saves it as JPEG at about 0.8 quality. This keeps covers small
  enough for WhatsApp to show the large preview card, on any Supabase plan. *(My call, from the builder check.)*
- BlockNote's `uploadFile` sends photos to the `blog` bucket and returns the public URL.
  Pasted or dropped images take the same path.
- On save, `content` (JSON) and `html` (BlockNote's HTML export) are stored together.
- The editor route is lazy-loaded (`React.lazy`), so the BlockNote chunk loads only there.

### Moving matchmaking

- In `main.tsx`, the matchmaking `App` is served when the host starts with `match.` (basename `''`)
  or the path is under `/match` (basename `/match`). This mirrors `onSparringHost` / `SPARRING_BASE`.
- The links in use today are under `/admin` (`App` is mounted with `basename="/admin"`), so the
  redirects are `/admin/<old path>` → `/match/<old path>`. The old paths are `waiting-player`, `waiting-list`,
  `history`, `player`, `internal`, `internal-match` and `internal/*`. They are permanent redirects in
  `vercel.json`, so they work before any JS loads.
  Bare paths like `/waiting-player` already go to `/` and stay that way.
  The redirects apply only on the main host (with a `has: host` condition or similar), so they never
  fire on `match.*`.
  They must not catch the blog admin's own `/admin`, `/admin/login` or `/admin/posts/<id>`.
  *(My call, from the builder check.)*
- Bare `/admin` now belongs to the blog admin, so an old bookmark of the courts page lands on the blog admin.
  This is accepted, and the blog admin shows a small link to the match tool.
- `/admin/login` belongs to the blog admin. Captains and admins sign in to matchmaking at
  `/match/login`, or `match.pbsor.org/login`. *(My call.)*
- Hard-coded `/admin/...` mentions in the matchmaking code (for example the photo note in
  `SecretLanding.tsx` and the hidden-entry comment in `App.tsx`) are updated to `/match/...`.
- `match.pbsor.org` needs a DNS record and a Vercel domain. The user does that by hand.

## Left to the builder

- Which BlockNote UI package to use (`@blocknote/mantine` or `@blocknote/shadcn`), with whichever has
  the fewest new dependencies that still works.
- Choosing between a Vercel function and Edge Middleware for link previews, and how it reads the
  built `index.html`.
- The exact slug format (lowercase, hyphenated, with any characters that aren't ASCII stripped)
  and how a slug clash is handled.
- The visual details of the list, the post page and the landing section, within the landing's existing styles.
