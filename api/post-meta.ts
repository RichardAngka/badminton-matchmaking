// Link previews for /blog/<slug>: messaging apps don't run JS, so the post's
// title and cover must be in the HTML the server sends.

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
