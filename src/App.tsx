import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import Nav from './components/Nav';

const Home = lazy(() => import('./pages/Home'));
const AhaPage = lazy(() => import('./pages/AhaPage'));
const DboPage = lazy(() => import('./pages/DboPage'));
const Lab = lazy(() => import('./pages/Lab'));
const PathLab = lazy(() => import('./pages/PathLab'));
const Compare = lazy(() => import('./pages/Compare'));
const Research = lazy(() => import('./pages/Research'));

function Loader() {
  return (
    <div className="loader">
      <div className="loader-ring" />
      <span>Growing feathers and polishing chitin…</span>
    </div>
  );
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

export default function App() {
  const loc = useLocation();
  if (!hasWebGL()) {
    return (
      <>
        <Nav />
        <main className="page"><div className="wrap">
          <h2>WebGL is not available</h2>
          <p className="muted">NATURA's 3D scenes need WebGL. Enable hardware acceleration in your browser settings, or use a recent Chrome, Edge, Firefox or Safari.
            The Benchmarks and Research pages work without 3D: <a href="/compare">Benchmarks</a> · <a href="/research">Research</a>.</p>
        </div></main>
      </>
    );
  }
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <>
      <Nav />
      <Suspense fallback={<Loader />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/aha" element={<AhaPage />} />
          <Route path="/dbo" element={<DboPage />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="/path" element={<PathLab />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/research" element={<Research />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
    </>
  );
}
