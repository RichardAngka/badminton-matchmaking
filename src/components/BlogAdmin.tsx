import { Suspense, lazy, useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createDraft, deletePost, listAllPosts, savePost, supabase } from '../supabase'
import { useIsEditor } from '../RoleContext'
import type { Post } from '../types'
import '../blog-admin.css'

const PostEditor = lazy(() => import('./PostEditor'))

/** /admin: the achievements blog editor. Only app_metadata admins get past the door. */
export function BlogAdmin() {
  const editor = useIsEditor()
  return (
    <div className="ba-page">
      <header className="ba-bar">
        <Link className="ba-brand" to="/"><img src="/Logo PB SOR.png" alt="" /> Admin blog</Link>
        <Drawer editor={editor} />
      </header>
      {editor ? (
        <Routes>
          <Route path="/" element={<PostList />} />
          <Route path="/posts/:id" element={<Suspense fallback={<p className="ba-main ba-note">Memuat editor…</p>}><PostEditor /></Suspense>} />
        </Routes>
      ) : <NotEditor />}
    </div>
  )
}

/**
 * The admin's menu, as a drawer from the right on every screen size.
 * ponytail: <details> is the open state, toggle and keyboard semantics for free
 * (same trick as the landing's menu); Escape and the backdrop just close it.
 */
function Drawer({ editor }: { editor: boolean }) {
  const { pathname } = useLocation()
  const close = (e: { currentTarget: Element }) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false }
  return (
    <details className="ba-drawer" onKeyDown={e => { if (e.key === 'Escape') close(e) }}>
      <summary aria-label="Menu"><span /><span /><span /></summary>
      <div className="ba-drawer-back" onClick={close} />
      <nav className="ba-drawer-panel" onClick={e => { if ((e.target as Element).closest('a, button')) close(e) }}>
        <div className="ba-drawer-head">
          <span>Menu</span>
          <button type="button" className="ba-drawer-x" aria-label="Tutup menu">×</button>
        </div>
        <Link to="/" aria-current={pathname === '/' ? 'page' : undefined}>Post</Link>
        <a href="/blog" target="_blank" rel="noreferrer">Lihat blog ↗</a>
        <a href="/match">Matchmaking</a>
        <a href="/sparring">Sparring</a>
        <a href="/" target="_blank" rel="noreferrer">Situs utama ↗</a>
        {editor && (
          <button type="button" className="ba-drawer-out" onClick={() => supabase?.auth.signOut()}>Keluar</button>
        )}
      </nav>
    </details>
  )
}

function NotEditor() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  useEffect(() => { supabase?.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session))) }, [])
  return (
    <main className="ba-main">
      <p className="ba-note">Akun ini bukan admin blog.</p>
      {signedIn
        ? <button className="btn btn-ghost" onClick={() => supabase?.auth.signOut().then(() => setSignedIn(false))}>Keluar</button>
        : <Link className="btn btn-primary" to="/login">Masuk</Link>}
    </main>
  )
}

function PostList() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [err, setErr] = useState('')
  const { data: posts, error } = useQuery({ queryKey: ['posts', 'all'], queryFn: listAllPosts })
  const done = { onSuccess: () => qc.invalidateQueries({ queryKey: ['posts'] }), onError: (e: Error) => setErr(e.message) }
  const create = useMutation({ mutationFn: createDraft, ...done, onSuccess: (id: string) => navigate(`/posts/${id}`) })
  const toggle = useMutation({ mutationFn: (p: Post) => savePost(p.id, { published: !p.published }), ...done })
  const remove = useMutation({ mutationFn: deletePost, ...done })

  return (
    <main className="ba-main">
      <div className="ba-head">
        <h1>Post</h1>
        <button className="btn btn-primary" disabled={create.isPending} onClick={() => create.mutate()}>Post baru</button>
      </div>
      {(err || error) && <p className="ba-err">{err || (error as Error).message}</p>}
      {posts?.length === 0 && <p className="ba-note">Belum ada post.</p>}
      <ul className="ba-list">
        {posts?.map(p => (
          <li key={p.id}>
            <Link to={`/posts/${p.id}`} className="ba-title">
              <strong>{p.title}</strong>
              <span>{p.event_date ?? 'tanpa tanggal'}</span>
            </Link>
            <span className={`ba-badge${p.published ? ' on' : ''}`}>{p.published ? 'Terbit' : 'Draft'}</span>
            <button className="btn btn-ghost" onClick={() => toggle.mutate(p)}>
              {p.published ? 'Batalkan terbit' : 'Terbitkan'}
            </button>
            <button className="btn btn-danger"
              onClick={() => confirm(`Hapus "${p.title}"? Tidak bisa dibatalkan.`) && remove.mutate(p.id)}>
              Hapus
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
