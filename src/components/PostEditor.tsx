import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView } from '@blocknote/mantine'
import '@blocknote/core/fonts/inter.css'
import '@blocknote/mantine/style.css'
import { deletePost, fetchPostById, savePost, uploadBlogImage } from '../supabase'
import { cleanSlug, slugFor } from '../blog'
import type { Post } from '../types'
import { useDialog } from '../ui'
import { PostView } from './Blog'

// Loaded only through React.lazy from BlogAdmin: BlockNote + Mantine are heavy
// and must never reach a visitor reading a post.

export default function PostEditor() {
  const { id = '' } = useParams()
  const { data: post, error, isLoading } = useQuery({
    queryKey: ['posts', id], queryFn: () => fetchPostById(id), staleTime: Infinity,
  })
  if (isLoading) return <main className="ba-main"><p className="ba-note">Memuat…</p></main>
  if (error) return <main className="ba-main"><p className="ba-err">{(error as Error).message}</p></main>
  if (!post) return <main className="ba-main"><p className="ba-note">Post tidak ditemukan. <Link to="/">Kembali</Link></p></main>
  return <Form post={post} />
}

type Fields = Pick<Post, 'title' | 'slug' | 'summary' | 'event_date' | 'cover_url' | 'published'>

function Form({ post }: { post: Post }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [f, setF] = useState<Fields>({
    title: post.title, slug: post.slug, summary: post.summary, event_date: post.event_date,
    cover_url: post.cover_url, published: post.published,
  })
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<string | null>(null)  // body HTML at the moment Pratinjau was opened
  const editor = useCreateBlockNote({
    initialContent: post.content?.length ? (post.content as never) : undefined,
    uploadFile: uploadBlogImage,
  })

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => { setF(x => ({ ...x, [k]: v })); setDirty(true) }

  // A ref as well as state: delete clears it and navigates in the same tick,
  // before the state update would reach the blocker.
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty

  // Unsaved work, leaving the app: tab close, reload, typed URL.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }  // returnValue: older Chromium/WebKit
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Unsaved work, leaving within the app: back link, logo, browser Back.
  const blocker = useBlocker(() => dirtyRef.current)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (confirm('Ada perubahan yang belum disimpan. Tinggalkan halaman?')) blocker.proceed()
    else blocker.reset()
  }, [blocker])

  async function save(published = f.published) {
    setErr(''); setNote('')
    // Hand-typed slugs are flattened so /blog/<slug> always resolves.
    const title = f.title.trim(), slug = cleanSlug(f.slug)
    if (!slug) return setErr('Slug wajib diisi (huruf, angka, tanda -).')
    if (published && !title) return setErr('Judul wajib diisi sebelum terbit.')
    setBusy(true)
    try {
      const content = editor.document
      // ponytail: html is admin-authored and RLS limits writers to app_metadata admins; sanitize if authorship ever widens.
      const html = editor.blocksToHTMLLossy(content)
      await savePost(post.id, { ...f, title, slug, published, content: content as unknown[], html })
      // Only now is it safe to drop the typed state's "unsaved" mark.
      setF(x => ({ ...x, title, slug, published }))
      setDirty(false)
      setNote(published ? 'Tersimpan & terbit.' : 'Tersimpan.')
      // Every posts query, this post's own included: reopening it must not
      // show (and then re-save over) the copy from before this save.
      qc.invalidateQueries({ queryKey: ['posts'] })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function cover(file: File | undefined) {
    if (!file) return
    setBusy(true); setErr('')
    try { set('cover_url', await uploadBlogImage(file)) } catch (e) { setErr((e as Error).message) }
    finally { setBusy(false) }
  }

  async function remove() {
    if (!confirm(`Hapus "${f.title}"? Tidak bisa dibatalkan.`)) return
    try {
      await deletePost(post.id)
      dirtyRef.current = false
      setDirty(false)
      qc.invalidateQueries({ queryKey: ['posts'] })
      navigate('/')
    } catch (e) { setErr((e as Error).message) }
  }

  return (
    <main className="ba-main ba-edit">
      <Link to="/" className="ba-side">← Semua post</Link>

      <label className="ba-field">Judul
        <input value={f.title} onChange={e => set('title', e.target.value)} />
      </label>
      <label className="ba-field">Slug (alamat: /blog/{f.slug || '…'})
        <span className="ba-row">
          <input value={f.slug} onChange={e => set('slug', e.target.value)} />
          <button type="button" className="btn btn-ghost" onClick={() => set('slug', slugFor(f.title, Date.now()))}>dari judul</button>
        </span>
      </label>
      <label className="ba-field">Ringkasan (satu kalimat, tampil di kartu & preview WhatsApp)
        <input value={f.summary ?? ''} onChange={e => set('summary', e.target.value || null)} />
      </label>
      <label className="ba-field">Tanggal acara
        <input type="date" value={f.event_date ?? ''} onChange={e => set('event_date', e.target.value || null)} />
      </label>
      <div className="ba-field">Foto sampul
        {f.cover_url && <img className="ba-cover" src={f.cover_url} alt="" />}
        <span className="ba-row">
          <input type="file" accept="image/*" onChange={e => cover(e.target.files?.[0])} />
          {f.cover_url && <button type="button" className="btn btn-ghost" onClick={() => set('cover_url', null)}>Hapus sampul</button>}
        </span>
      </div>

      <div className="ba-editor">
        <BlockNoteView editor={editor} theme="dark" onChange={() => setDirty(true)} />
      </div>

      {err && <p className="ba-err" role="alert">{err}</p>}
      {note && <p className="ba-note" role="status">{note}</p>}

      <div className="ba-actions">
        <button className="btn btn-primary" disabled={busy} onClick={() => save()}>Simpan</button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => save(!f.published)}>
          {f.published ? 'Batalkan terbit' : 'Terbitkan'}
        </button>
        {f.published && !dirty && <a className="btn btn-ghost" href={`/blog/${f.slug}`} target="_blank" rel="noreferrer">Lihat post</a>}
        <button className="btn btn-ghost" onClick={() => setPreview(editor.blocksToHTMLLossy(editor.document))}>Pratinjau</button>
        <button className="btn btn-danger" disabled={busy} onClick={remove}>Hapus</button>
      </div>

      {preview !== null && (
        <Preview post={{ ...f, html: preview }} onClose={() => setPreview(null)} />
      )}
    </main>
  )
}

/** The post exactly as visitors will see it, from what is in the editor now — saved or not. */
function Preview({ post, onClose }: { post: Parameters<typeof PostView>[0]['post']; onClose: () => void }) {
  const dialog = useDialog(onClose)
  return (
    <div className="ba-preview" {...dialog} aria-label="Pratinjau post">
      <div className="ba-preview-bar">
        <span>Pratinjau — tampilan untuk pengunjung. Belum tentu sudah disimpan.</span>
        <button className="btn btn-primary" onClick={onClose}>Tutup</button>
      </div>
      <div className="sx-page"><PostView post={post} /></div>
    </div>
  )
}
