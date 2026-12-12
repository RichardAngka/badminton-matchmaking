# Achievements Blog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a public achievements blog at `/blog`, edited by blog admins at `/admin` in BlockNote. The matchmaking tool moves to `match.pbsor.org` and `/match`, and shared post links preview with their photo.

**Architecture:**
- **Pure helpers** live in `src/blog.ts` (slug, image fitting, image shrink) and `src/route.ts` (which app a host and path get). Each has one runnable `*.check.ts`.
- **Posts** are stored in a new Supabase `posts` table and a new `blog` bucket. RLS checks `app_metadata.role`.
- **Public pages** extend `SecretLanding`.
- **The admin** is a new `BlogAdmin` behind `AuthGate`, with a lazy-loaded BlockNote `PostEditor`.
- **Link previews** come from one Vercel function, `api/post-meta.ts`, which injects meta tags into `index.html` for `/blog/<slug>`.

**Tech Stack:**
- React 18, react-router 7, TanStack Query, Supabase JS, Vite, Vercel.
- BlockNote (`@blocknote/core`, `@blocknote/react`, `@blocknote/mantine` and its Mantine peers).
- No test framework: checks run with `node --experimental-strip-types`.

**Spec:** docs/superpowers/specs/2026-12-12-achievements-blog-design.md

## Global Constraints

**Access**
- Admin rules in the database and storage check `(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'`. They never check `user_metadata`.
- In the UI, the blog admin is decided by `session.user.app_metadata?.role === 'admin'`. `AuthGate`'s existing `admin` flag (from `user_metadata`) is unchanged.

**Loading**
- Public pages never import `@blocknote/*`. They render the stored `posts.html`. The editor loads only through `React.lazy`.

**Images**
- Images are shrunk in the browser before upload: longest side at most **1600 px**, JPEG quality **0.8**, never upscaled. A file that isn't an image is uploaded unchanged.

**URLs**
- Matchmaking is served at host `match.*` (basename `''`) and at path `/match` (basename `/match`).
- Old links `/admin/<waiting-player|waiting-list|history|player|internal|internal-match|internal/*>` get a permanent redirect to `/match/<same>`. This happens only on hosts that don't start with `match.` or `sparring.`.
- `/admin`, `/admin/login` and `/admin/posts/<id>` belong to the blog admin.
- Public paths are `/`, `/rank`, `/blog` and `/blog/<slug>`. Any other non-app path is sent to `/`, as it is today.

**Copy**
- Public pages are in English, like the landing. Admin screens are in Indonesian, like the rest of the tool.

**Code style**
- Keep the repo's style: `ponytail:` comments for deliberate shortcuts, Supabase helpers in `src/supabase.ts` that check for `null`, and CSS in `src/secret.css` with `sx-` prefixed classes for the public pages.

**Commits**
- Commit messages are conventional (`feat:`, `fix:` and so on) and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A title with no ASCII letters** (e.g. `🏆 Juara!`) still gets a usable slug. It falls back to `post-<base36 time>` rather than an empty string or `-`. Owned by Task 1.
2. **A title or summary with `"`, `<` or `&`** must not break the injected meta tags or allow HTML injection into the preview page. Owned by Task 1.
3. **A slug that another post already uses** shows a clear Indonesian error, and nothing typed in the editor is lost. Owned by Task 4.
4. **Leaving the editor with unsaved changes** (closing the tab or navigating away) warns first. Owned by Task 4.
5. **A signed-in captain or self-registered account opening `/admin`** sees "not a blog admin", never the editor. Owned by Task 3.

---

### Task 1: Pure helpers (slug, image fit, meta injection)

**Files:**
- Create: `src/blog.ts`, `src/blog.check.ts`, `api/post-meta.ts` (only the exported pure `injectMeta` in this task)

**Interfaces — Produces:**
- `src/blog.ts`. It has **no imports**, so node can run it.
  - `slugFor(title: string, now: number): string`: lowercase, with diacritics stripped (NFKD plus removing combining marks). Every run of characters other than `[a-z0-9]` becomes `-`, then leading and trailing `-` are trimmed and the result is cut to 80 characters. If that leaves nothing, it returns `` `post-${now.toString(36)}` ``.
  - `fitWithin(w: number, h: number, max: number): { w: number; h: number }`: scales down so that the longest side is at most `max`. It never upscales and rounds to integers.
  - `shrinkImage(file: File): Promise<Blob>`: returns a file that isn't an image (`!file.type.startsWith('image/')`) or is a GIF unchanged. Otherwise it uses `createImageBitmap`, a canvas sized by `fitWithin(…, 1600)` and `toBlob('image/jpeg', 0.8)`.
- `api/post-meta.ts`:
  - `export type MetaPost = { title: string; summary: string | null; cover_url: string | null }`
  - `export function injectMeta(html: string, post: MetaPost, url: string): string`. It replaces the `<title>…</title>` in `html` with `<title>{title} — PB SOR</title>`, then adds the following right before `</head>`: `og:title`, `og:description` (the summary, or nothing if null), `og:image` (only if there is a `cover_url`), `og:url`, `og:type=article` and `twitter:card=summary_large_image`. Every value is escaped with `&amp; &lt; &gt; &quot;`.

- [ ] **Step 1: Write `src/blog.check.ts`.** It imports from `./blog.ts` and `../api/post-meta.ts`, uses `node:assert/strict` and prints `ok` at the end. The assertions:
  - `slugFor('PB SOR Juara Sirnas Medan 2026', 0) === 'pb-sor-juara-sirnas-medan-2026'`
  - `slugFor('Résultats: Ganda Putra!!', 0) === 'resultats-ganda-putra'`
  - `slugFor('🏆 ', 36) === 'post-10'`
  - `slugFor('a'.repeat(100), 0).length === 80`
  - `deepEqual(fitWithin(4000, 3000, 1600), { w: 1600, h: 1200 })`
  - `deepEqual(fitWithin(3000, 4000, 1600), { w: 1200, h: 1600 })`
  - `deepEqual(fitWithin(800, 600, 1600), { w: 800, h: 600 })` (no upscaling)
  - Let `out = injectMeta('<html><head><title>PB SOR</title></head><body></body></html>', { title: 'Juara "A" & <B>', summary: null, cover_url: 'https://x/c.jpg' }, 'https://pbsor.org/blog/a')`. Then `out` includes `<title>Juara &quot;A&quot; &amp; &lt;B&gt; — PB SOR</title>` and `property="og:image" content="https://x/c.jpg"`, does not include `og:description`, and does not include `<B>`.
  - `injectMeta(same html, { title: 'T', summary: 'S', cover_url: null }, 'u')` does not include `og:image`.
- [ ] **Step 2:** Run `node --experimental-strip-types src/blog.check.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `src/blog.ts` and the `injectMeta` / `MetaPost` exports in `api/post-meta.ts`, following the Interfaces above. `api/post-meta.ts` imports nothing except `node:` builtins (none are needed yet in this task).
- [ ] **Step 4:** Run `node --experimental-strip-types src/blog.check.ts`. Expected: prints `ok`, exits 0. Also run `npx tsc --noEmit`. Expected: no errors.
- [ ] **Step 5:** Commit: `feat(blog): slug, image fit and meta injection helpers`.

### Task 2: Schema, types and data access

**Files:**
- Modify: `supabase-schema.sql` (append a section), `src/types.ts` (append), `src/supabase.ts` (append)

**Interfaces:**
- Consumes: `shrinkImage`, `slugFor` from Task 1.
- Produces, in `types.ts`:
  - `interface Post { id: string; slug: string; title: string; summary: string | null; cover_url: string | null; event_date: string | null /* YYYY-MM-DD */; content: unknown[] | null; html: string | null; published: boolean; updated_at: string }`
  - `type PostCard = Pick<Post, 'slug' | 'title' | 'summary' | 'cover_url' | 'event_date'>`
- Produces, in `supabase.ts`. All functions throw `Error` with the Supabase message on failure, except where noted.
  - `listPublishedPosts(limit?: number): Promise<PostCard[]>`. Ordered by `event_date desc nulls last`, then `created_at desc`. Returns `[]` when `supabase` is null.
  - `fetchPublishedPost(slug: string): Promise<Post | null>`. Returns null when the post is missing or unpublished (RLS hides it).
  - `listAllPosts(): Promise<Post[]>`. Same order. For admins.
  - `fetchPostById(id: string): Promise<Post | null>`
  - `createDraft(): Promise<string>`. Inserts `{ title: 'Tanpa judul', slug: slugFor('', Date.now()), published: false }` and returns the new id.
  - `savePost(id: string, patch: Partial<Omit<Post, 'id'>>): Promise<void>`. Sets `updated_at = now`. Postgres error code `23505` throws `Error('Slug sudah dipakai post lain — ganti slug-nya.')`.
  - `deletePost(id: string): Promise<void>`
  - `uploadBlogImage(file: File): Promise<string>`. Calls `shrinkImage(file)`, uploads to bucket `blog` at `` `${Date.now()}-${random}.${jpg|original ext}` `` and returns the public URL. Modelled on `uploadPlayerPhoto`.

- [ ] **Step 1:** Append to `supabase-schema.sql` a section `-- ── Achievements blog (/blog, /admin) ──`, run once like the rest. It contains:
  - The `posts` table, with the columns from the spec plus `created_at timestamptz default now()` and `updated_at timestamptz default now()`.
  - `ALTER TABLE posts ENABLE ROW LEVEL SECURITY`.
  - The policy `"read published or admin"` FOR SELECT USING `(published OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')`.
  - The policies `"admin insert"`, `"admin update"` and `"admin delete"`, each restricted to the same JWT check.
  - The bucket `blog` (public, `ON CONFLICT DO NOTHING`) and the policy `"blog image upload"` on `storage.objects` FOR INSERT TO authenticated, WITH CHECK `bucket_id = 'blog' AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'`.
  - A commented grant snippet: `UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' WHERE email IN ('ADMIN_EMAIL_HERE');`. Add a note that it names emails on purpose, never copying `user_metadata`, and that the admin has to sign out and back in to get a new JWT.
  - A `ponytail:` note that replaced images aren't deleted.
- [ ] **Step 2:** Add the types and the functions, following the Interfaces above.
- [ ] **Step 3:** Run `npx tsc --noEmit`. Expected: no errors. Run `node --experimental-strip-types src/blog.check.ts`. Expected: `ok`.
- [ ] **Step 4:** Commit: `feat(blog): posts table, blog bucket and data helpers`.

### Task 3: Move matchmaking to /match and match.*, mount the blog admin shell

**Files:**
- Create: `src/route.ts`, `src/route.check.ts`, `src/components/BlogAdmin.tsx`
- Modify: `src/main.tsx`, `vercel.json`, `src/RoleContext.ts`, `src/AuthGate.tsx`, `src/components/SecretLanding.tsx:132` (comment `/admin/internal/player` → `/match/internal/player`), `src/App.tsx:341` (comment `/admin/internal` → `/match/internal`)

**Interfaces:**
- Consumes: `listAllPosts`, `createDraft`, `savePost`, `deletePost` from Task 2.
- Produces:
  - `src/route.ts`, with no imports: `type AppPick = { app: 'match' | 'sparring' | 'blogAdmin' | 'landing'; base: string } | { app: 'home' }`, and `pickApp(host: string, path: string): AppPick`. The rules, in order:
    1. A host starting with `sparring.` gives `sparring`, base `''`.
    2. A host starting with `match.` gives `match`, base `''`.
    3. A path under `/sparring` gives `sparring`, base `/sparring`.
    4. A path under `/match` gives `match`, base `/match`.
    5. A path under `/admin` gives `blogAdmin`, base `/admin`.
    6. The path with trailing slashes removed, if it is `/`, `/rank`, `/blog` or matches `^/blog/[^/]+$`, gives `landing`, base `''`.
    7. Anything else gives `home`.
  - `RoleContext.ts`: `Role` gains `editor: boolean`. The default is `false`. Add `export const useIsEditor = () => useContext(RoleCtx).editor`.
  - `AuthGate`: `editor: session.user.app_metadata?.role === 'admin'` in the role, and an optional prop `heading?: string` that replaces `'Papan matchmaking'` on the login screen.
  - `BlogAdmin.tsx` exports `function BlogAdmin()`, with its own `<Routes>`:
    - `/` shows the post list: title, date, a Draft/Terbit badge, a publish/unpublish toggle, delete with `useDialog` confirmation, "Post baru" which calls `createDraft` then navigates to `/posts/<id>`, and a small link to `/match`.
    - `/posts/:id` shows a placeholder in this task. Task 4 replaces it.
    - When `!useIsEditor()`, it shows `Akun ini bukan admin blog.` with a link to `/admin/login` (and a sign-out button when signed in) instead of the list.

- [ ] **Step 1: Write `src/route.check.ts`.** It uses `assert` and prints `ok`. Each line is `pickApp(host, path)` and the expected result:
  - `('pbsor.org', '/')` gives `{app:'landing',base:''}`
  - `('pbsor.org', '/blog/')` gives landing
  - `('pbsor.org', '/blog/juara-2026')` gives landing
  - `('pbsor.org', '/blog/a/b')` gives `{app:'home'}`
  - `('pbsor.org', '/admin/posts/x')` gives `{app:'blogAdmin',base:'/admin'}`
  - `('pbsor.org', '/match/internal/absen')` gives `{app:'match',base:'/match'}`
  - `('pbsor.org', '/matchday')` gives `{app:'home'}` (the prefix has to match a whole segment)
  - `('match.pbsor.org', '/history')` gives `{app:'match',base:''}`
  - `('match.pbsor.org', '/blog')` gives match
  - `('sparring.pbsor.org', '/match')` gives `{app:'sparring',base:''}`
  - `('pbsor.org', '/sparring')` gives `{app:'sparring',base:'/sparring'}`
  - `('pbsor.org', '/waiting-player')` gives `{app:'home'}`
- [ ] **Step 2:** Run `node --experimental-strip-types src/route.check.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `src/route.ts`.
- [ ] **Step 4:** Run the check. Expected: `ok`.
- [ ] **Step 5: Rewrite `main.tsx` to use `pickApp(location.hostname, location.pathname)`.**
  - `home` gives `location.replace('/')` before render.
  - `match` gives `<BrowserRouter basename={base || undefined}><AuthGate><App/></AuthGate></BrowserRouter>`.
  - `sparring` stays as it is.
  - `blogAdmin` gives `<BrowserRouter basename="/admin"><AuthGate heading="Admin blog"><BlogAdmin/></AuthGate></BrowserRouter>`.
  - `landing` gives `<SecretLanding/>`.
  - Remove the now-unused `onSparringHost` / `SPARRING_BASE` path logic from `main.tsx`, but keep the exports in `Sparring.tsx`, which still uses them. Update the header comment to describe the new split.
- [ ] **Step 6: Add `"redirects"` to `vercel.json`, before `rewrites`.** There are two permanent entries:
  - source `/admin/:p(waiting-player|waiting-list|history|player|internal|internal-match)` to `/match/:p`
  - source `/admin/internal/:rest*` to `/match/internal/:rest*`

  Each has `"missing": [{ "type": "host", "value": "(match|sparring)\\..*" }]`.
- [ ] **Step 7:** Implement the `RoleContext`, `AuthGate` and `BlogAdmin` changes, following the Interfaces above. Update the two comments.
- [ ] **Step 8:** Run `npx tsc --noEmit` and `npm run build`. Expected: both succeed.
- [ ] **Step 9: Check in the browser with `preview_start` (name from `.claude/launch.json`).**
  - `/match` shows the courts board.
  - `/match/internal` shows the internal tabs.
  - `/admin`, signed out, shows `Akun ini bukan admin blog.` and the login link.
  - `/admin/login` shows the heading "Admin blog".
  - `/blog` shows the landing (no redirect).
  - `/xyz` redirects to `/`.

  The `vercel.json` redirects can't be tested locally. They're checked in Task 6.
- [ ] **Step 10:** Commit: `feat: move matchmaking to /match and match.*, blog admin at /admin`.

### Task 4: BlockNote post editor

**Files:**
- Create: `src/components/PostEditor.tsx`
- Modify: `package.json` (dependencies), `src/components/BlogAdmin.tsx` (lazy route)

**Interfaces:**
- Consumes: `fetchPostById`, `savePost`, `deletePost`, `uploadBlogImage` (Task 2), `slugFor` (Task 1), `useDialog` (`src/ui.ts`).
- Produces: `export default function PostEditor()`, a default export so `React.lazy(() => import('./PostEditor'))` works. It reads `:id` from `useParams`.

- [ ] **Step 1:** Run `npm i @blocknote/core @blocknote/react @blocknote/mantine @mantine/core @mantine/hooks`. Confirm there's no peer-dependency error against React 18. If the latest BlockNote needs React 19, pin the newest BlockNote release whose peer range includes React 18, and note the version in the commit message.
- [ ] **Step 2: Implement `PostEditor`.**
  - **Layout:** fields for title, slug (with a "dari judul" button that sets `slugFor(title, Date.now())`), a one-line summary, the event date (`<input type="date">`) and the cover image (file input that calls `uploadBlogImage`, with a preview). Below them is the BlockNote editor, created with `useCreateBlockNote({ initialContent: post.content ?? undefined, uploadFile: uploadBlogImage })` and rendered with `BlockNoteView` from `@blocknote/mantine` and its CSS imports.
  - **Actions:** Simpan, Terbitkan/Batalkan terbit, Hapus (confirmed with `useDialog`, then navigates to `/`), and "Lihat post" (`/blog/<slug>`, opens in a new tab, shown when published).
  - **Saving:** writes `{ title, slug, summary, event_date, cover_url, content: editor.document, html: await editor.blocksToHTMLLossy(editor.document) }`. Publishing requires a non-empty title and slug.
  - **Errors:** shown inline in Indonesian, for example the `savePost` slug-clash message. All typed state is kept when a save fails (Review Focus 3).
  - **Unsaved changes:** a `dirty` flag is set by any field change or the editor's `onChange` and cleared after a successful save. While dirty, add a `beforeunload` listener and confirm before the in-app back link (Review Focus 4).
  - The public HTML isn't sanitized. Add the comment `// ponytail: html is admin-authored and RLS limits writers to app_metadata admins; sanitize if authorship ever widens.`
- [ ] **Step 3:** In `BlogAdmin`, route `/posts/:id` to `<Suspense fallback="…"><PostEditor/></Suspense>` with `const PostEditor = lazy(() => import('./PostEditor'))`.
- [ ] **Step 4:** Run `npm run build`. Expected: success. Confirm in the build output that BlockNote and Mantine are in a separate chunk, not the main `index-*.js`. Run `grep -l blocknote dist/assets/index-*.js` and expect no match.
- [ ] **Step 5: Check in the browser against a Supabase project where the schema SQL has been run and the test account has the admin role.** If no such account is available in this session, stop and ask the user to run the SQL and sign in in the preview. Never type a real password.
  - Create a post, type a heading and a paragraph, drop in an image, and save.
  - Reload: the content is back.
  - Give a second post the same slug and save: the clash message shows and the text is kept.
  - Edit and then try to leave: a warning shows.
  - Signed in as a captain account, `/admin` shows "bukan admin blog".
- [ ] **Step 6:** Commit: `feat(blog): BlockNote post editor with image upload`.

### Task 5: Public blog pages and landing section

**Files:**
- Create: `src/components/Blog.tsx`
- Modify: `src/components/SecretLanding.tsx`, `src/secret.css`

**Interfaces:**
- Consumes: `listPublishedPosts`, `fetchPublishedPost` (Task 2), `PostCard` / `Post` (types).
- Produces:
  - `Blog.tsx` exports `BlogList()`, `BlogPost({ slug }: { slug: string })` and `LatestPosts()` (the home section, the latest 3, rendering nothing when there are no posts).
  - `SecretLanding.tsx` exports `SPONSORS`, `IG`, `Bar` and `End`.
  - `Bar` and `End` change their `onRank: boolean` prop to `page: 'home' | 'rank' | 'blog'`. Section anchors use `/` + hash when `page !== 'home'`, and `aria-current` is set on the matching nav link.

- [ ] **Step 1: Change `SecretLanding`.**
  - Derive `page` from the path: `/rank` is rank; `/blog` or `/blog/<slug>` is blog; everything else is home.
  - Add a "Blog" link to the nav (after Rankings) and to the footer.
  - On blog pages, render `<Bar page="blog"/>`, then `BlogList` or `BlogPost`, then `<End page="blog" …/>`.
  - On home, put `<LatestPosts/>` as a section `id="achievements"` between rankings and partners.
- [ ] **Step 2: Implement `Blog.tsx`.**
  - **Cards:** cover, formatted `event_date` (`d MMM yyyy` via `date-fns`, which is already installed), title and summary, linking to `/blog/<slug>`.
  - **`BlogPost`:** cover hero, date, `<h1>` title, summary, then the HTML in `<div className="sx-post-body" dangerouslySetInnerHTML={{ __html: post.html ?? '' }}/>`.
  - **Bottom of the post:** a "Supported by" strip of `SPONSORS` logos, then a join call to action: "Want to play with us?" with a button to `IG`.
  - **Not found:** `Post not found.` with a link to `/blog`.
  - **Titles:** set `document.title` to `<title> — PB SOR` on a post and `Achievements — PB SOR` on the list.
- [ ] **Step 3:** Add `sx-post-*`, `sx-card*` and `sx-post-body` styles to `secret.css`, using the existing landing tokens. Body styles cover `h1`–`h3`, `p`, `ul/ol`, `img` (`max-width:100%; height:auto`) and `blockquote`.
- [ ] **Step 4:** Run `npm run build`. Expected: success. Run `grep -l blocknote dist/assets/index-*.js`. Expected: no match.
- [ ] **Step 5: Check in the browser.**
  - `/` shows the achievements section with the published post from Task 4. Drafts don't show.
  - `/blog` lists it.
  - `/blog/<slug>` renders the body, the sponsors and the call to action.
  - `/blog/nope` shows "not found".
  - At the mobile size (375 px), cover and body images don't overflow.
  - Take a screenshot.
- [ ] **Step 6:** Commit: `feat(blog): public blog list, post page and landing section`.

### Task 6: Link-preview function and deploy check

**Files:**
- Modify: `api/post-meta.ts` (add the handler), `vercel.json` (add a rewrite)

**Interfaces:**
- Consumes: `injectMeta` (Task 1, same file).
- Produces: `export async function GET(req: Request): Promise<Response>`.

- [ ] **Step 1: Implement `GET`.**
  - Read `slug` from `new URL(req.url).searchParams`.
  - Fetch `${process.env.VITE_SUPABASE_URL}/rest/v1/posts?slug=eq.${encodeURIComponent(slug)}&published=eq.true&select=title,summary,cover_url`, with headers `apikey` and `Authorization: Bearer` set to `VITE_SUPABASE_PUBLISHABLE_KEY ?? VITE_SUPABASE_ANON_KEY`.
  - **Found:** return `injectMeta(html, post, origin + '/blog/' + slug)` with `content-type: text/html; charset=utf-8` and `cache-control: public, s-maxage=300, stale-while-revalidate=86400`.
  - **Missing post or any error in the Supabase fetch:** return the plain `index.html` with status 200.
  - Read the built `index.html` from disk with `readFileSync(join(process.cwd(), 'dist/index.html'), 'utf8')`, using `node:fs` and `node:path`, which are the only imports allowed in this file. Don't fetch it over HTTP: preview deployments behind Vercel Deployment Protection would answer that request with a 401.
- [ ] **Step 2:** In `vercel.json`, add `{ "source": "/blog/:slug", "destination": "/api/post-meta?slug=:slug" }` to `rewrites` before the catch-all, and add `"functions": { "api/post-meta.ts": { "includeFiles": "dist/index.html" } }`.
- [ ] **Step 3:** Run `node --experimental-strip-types src/blog.check.ts`. Expected: `ok`. Run `npm run build`. Expected: success.
- [ ] **Step 4: Ask the user before deploying.** A Vercel preview deploy publishes a URL, so get the user's yes in chat first. Then deploy a preview and run these checks against the preview URL:
  - `curl -s <preview>/blog/<slug> | grep og:title` shows the post title.
  - `curl -sI <preview>/admin/internal/absen` shows `308` to `/match/internal/absen`.
  - `curl -sI <preview>/admin/posts/x` is not redirected.
  - `curl -s <preview>/blog/nope` returns 200 with the plain title.
- [ ] **Step 5:** Commit: `feat(blog): link previews for shared posts`.

**Handover to the user (not code), listed in the final summary:**
1. Run the new SQL section in Supabase, with their admin email filled in.
2. Sign out and back in.
3. Add `match.pbsor.org` as a CNAME in DNS and as a domain in the Vercel project.
4. Paste a post link into WhatsApp to see the preview.
