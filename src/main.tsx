import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, RouterProvider, createBrowserRouter } from 'react-router-dom'
import { App } from './App'
import { AuthGate } from './AuthGate'
import { SecretLanding } from './components/SecretLanding'
import { Sparring } from './components/Sparring'
import { BlogAdmin } from './components/BlogAdmin'
import { pickApp } from './route'
import './App.css'

const qc = new QueryClient()

// One bundle, four apps, picked by host and path (rules and checks in route.ts):
// - the public landing owns /, /rank and /blog/*;
// - the matchmaking tool lives on match.* or under /match (it used to be /admin;
//   vercel.json redirects the old links);
// - /admin is now the blog editor, for app_metadata admins only;
// - sparring keeps its sparring.* host and /sparring path.
// Each tool gets its own router so <base>/login lands back on that tool.
const pick = pickApp(window.location.hostname, window.location.pathname)

// Anything outside those goes back to the front door rather than rendering the
// landing under a URL that does not exist. Done before render so there is no
// flash of the wrong page; each tool polices its own paths inside.
if (pick.app === 'home') window.location.replace('/')

// The blog admin runs on a data router: the editor needs useBlocker to stop
// in-app navigation (logo, back link, browser Back) from dropping unsaved work.
const blogRouter = pick.app === 'blogAdmin'
  ? createBrowserRouter(
    [{ path: '*', element: <AuthGate heading="Admin blog"><BlogAdmin /></AuthGate> }],
    { basename: pick.base },
  )
  : null

function Root() {
  if (pick.app === 'home') return null
  const base = pick.base || undefined
  switch (pick.app) {
    case 'match':
      return <BrowserRouter basename={base}><AuthGate><App /></AuthGate></BrowserRouter>
    case 'sparring':
      return <BrowserRouter basename={base}><AuthGate sparring><Sparring /></AuthGate></BrowserRouter>
    case 'blogAdmin':
      return <RouterProvider router={blogRouter!} />
    case 'landing':
      return <SecretLanding />
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <Root />
    </QueryClientProvider>
  </StrictMode>,
)
