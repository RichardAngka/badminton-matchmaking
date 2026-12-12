// Link previews for /blog/<slug>: messaging apps don't run JS, so the post's
// title and cover must be in the HTML the server sends. vercel.json rewrites
// /blog/:slug here and bundles dist/index.html with this function.
// .mts, not .ts: Vercel compiles .ts with the repo tsconfig (module ESNext) into a
// .js file that Node then loads as CommonJS (package.json has no "type"), so the
// function died on its first `import` — FUNCTION_INVOCATION_FAILED on every call.
// .mts compiles to .mjs, which every Node version loads as an ES module.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type MetaPost = { title: string; summary: string | null; cover_url: string | null }

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Puts the post's title and og/twitter tags into the built index.html. */
export function injectMeta(html: string, post: MetaPost, url: string): string {
  const prop = (p: string, v: string) => `<meta property="${p}" content="${esc(v)}" />`
  const tags = [
    prop('og:title', post.title),
    post.summary ? prop('og:description', post.summary) : '',
    post.cover_url ? prop('og:image', post.cover_url) : '',
    prop('og:url', url),
    prop('og:type', 'article'),
    '<meta name="twitter:card" content="summary_large_image" />',
  ].filter(Boolean).join('\n    ')
  return html
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(post.title)} — PB SOR</title>`)
    .replace('</head>', () => `    ${tags}\n  </head>`)
}

/**
 * Serves the SPA shell for /blog/<slug> with that post's meta tags filled in.
 * Unknown, unpublished or unreachable → the plain shell, always 200: the page
 * itself then shows "not found" or retries; a preview is never worth an error.
 */
/**
 * The built SPA shell. Disk first (bundled via vercel.json includeFiles; also
 * dodges Deployment Protection, which answers a self-fetch on previews with 401),
 * then the site's own /index.html when the file was not bundled — production
 * crashed with ENOENT before this fallback existed.
 */
async function shell(origin: string): Promise<{ html: string; from: 'disk' | 'fetch' }> {
  try {
    return { html: readFileSync(join(process.cwd(), 'dist/index.html'), 'utf8'), from: 'disk' }
  } catch {
    const res = await fetch(`${origin}/index.html`)
    if (!res.ok) throw new Error(`index.html ${res.status}`)
    return { html: await res.text(), from: 'fetch' }
  }
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const { html, from } = await shell(url.origin)
  const page = (body: string) => new Response(body, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, s-maxage=300, stale-while-revalidate=86400',
      'x-shell': from,  // which source served the shell; for diagnosing deploys
    },
  })
  const slug = url.searchParams.get('slug') ?? ''
  const base = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY
  if (!slug || !base || !key) return page(html)
  try {
    const res = await fetch(
      `${base}/rest/v1/posts?slug=eq.${encodeURIComponent(slug)}&published=eq.true&select=title,summary,cover_url`,
      // apikey alone: new sb_publishable_ keys are not JWTs and must not go in Authorization.
      { headers: { apikey: key } },
    )
    const [post] = res.ok ? ((await res.json()) as MetaPost[]) : []
    return page(post ? injectMeta(html, post, `${url.origin}/blog/${encodeURIComponent(slug)}`) : html)
  } catch {
    return page(html)
  }
}
