import { Suspense, lazy, useEffect, useState } from 'react'
import { Link, Route, Routes, useNavigate } from 'react-router-dom'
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
        <a className="ba-side" href="/match">Matchmaking →</a>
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
