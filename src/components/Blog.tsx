import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchPublishedPost, listPublishedPosts } from '../supabase'
import type { Post, PostCard } from '../types'
import { IG, SPONSORS } from './SecretLanding'

// Public achievements pages. They render the HTML stored on save and must never
// import BlockNote: that lives in the lazy admin chunk only.

// 'YYYY-MM-DD' read as local midnight, so the day never slips across time zones.
const day = (d: string | null) =>
  d ? new Date(`${d}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

function Card({ p }: { p: PostCard }) {
  return (
    <a className="sx-card" href={`/blog/${p.slug}`}>
      {p.cover_url ? <img src={p.cover_url} alt="" loading="lazy" /> : <span className="sx-card-blank" />}
      <span className="sx-card-in">
        {p.event_date && <time dateTime={p.event_date}>{day(p.event_date)}</time>}
        <strong>{p.title}</strong>
        {p.summary && <span>{p.summary}</span>}
      </span>
    </a>
  )
}

/** Home-page section: the latest three, or nothing at all before the first post. */
export function LatestPosts() {
  const { data } = useQuery({ queryKey: ['posts', 'latest'], queryFn: () => listPublishedPosts(3) })
  if (!data?.length) return null
  return (
    <section className="sx-blog" id="achievements">
      <div className="sx-wrap">
        <p className="sx-label">Achievements</p>
        <h2 className="sx-h">Where the club has won.</h2>
        <div className="sx-cards">{data.map(p => <Card key={p.slug} p={p} />)}</div>
        <a className="sx-more" href="/blog">All achievements</a>
      </div>
    </section>
  )
}

export function BlogList() {
  const { data, isLoading, error } = useQuery({ queryKey: ['posts', 'published'], queryFn: () => listPublishedPosts() })
  useEffect(() => { document.title = 'Achievements — PB SOR' }, [])
  return (
    <section className="sx-blog sx-rank-page">
      <div className="sx-wrap">
        <p className="sx-label">Achievements</p>
        <h1 className="sx-h">Results from the courts.</h1>
        {isLoading && <p className="sx-sub">Loading…</p>}
        {error && <p className="sx-sub">Couldn&apos;t load posts. Try again in a moment.</p>}
        {data?.length === 0 && <p className="sx-sub">No posts yet.</p>}
        <div className="sx-cards">{data?.map(p => <Card key={p.slug} p={p} />)}</div>
      </div>
    </section>
  )
}

export function BlogPost({ slug }: { slug: string }) {
  const { data: post, isLoading, error } = useQuery({ queryKey: ['posts', 'slug', slug], queryFn: () => fetchPublishedPost(slug) })
  useEffect(() => { if (post) document.title = `${post.title} — PB SOR` }, [post])

  if (isLoading) return <section className="sx-post"><div className="sx-wrap"><p className="sx-sub">Loading…</p></div></section>
  if (error || !post) {
    return (
      <section className="sx-post">
        <div className="sx-wrap sx-post-col">
          <h1 className="sx-h">{error ? 'Couldn’t load this post.' : 'Post not found.'}</h1>
          <a className="sx-more" href="/blog">All achievements</a>
        </div>
      </section>
    )
  }
  return <PostView post={post} />
}

/** What a visitor sees for one post. Shared with the editor's Pratinjau, so the preview can't drift from the real page. */
export function PostView({ post }: { post: Pick<Post, 'title' | 'summary' | 'cover_url' | 'event_date' | 'html'> }) {
  return (
    <article className="sx-post">
      {post.cover_url && <img className="sx-post-cover" src={post.cover_url} alt="" fetchPriority="high" />}
      <div className="sx-wrap sx-post-col">
        <a className="sx-more" href="/blog">← All achievements</a>
        {post.event_date && <time className="sx-label" dateTime={post.event_date}>{day(post.event_date)}</time>}
        <h1 className="sx-h">{post.title}</h1>
        {post.summary && <p className="sx-sub">{post.summary}</p>}
        <div className="sx-post-body" dangerouslySetInnerHTML={{ __html: post.html ?? '' }} />

        <div className="sx-post-sponsors">
          <p className="sx-label">Supported by</p>
          <div className="sx-post-logos">
            {SPONSORS.map(s => (
              <div key={s.name} className={`sx-logo${s.tone ? ` sx-tone-${s.tone}` : ''}`}>
                {s.src ? <img src={s.src} alt={s.name} loading="lazy" /> : <span className="sx-logo-name">{s.name}</span>}
              </div>
            ))}
          </div>
        </div>

        <div className="sx-post-join">
          <h2 className="sx-h">Want to play with us?</h2>
          <p className="sx-sub">Every level has a place on the ladder. Message us to join a session.</p>
          <a className="sx-cta" href={IG} target="_blank" rel="noreferrer">Message us on Instagram</a>
        </div>
      </div>
    </article>
  )
}
