import { NavLink } from 'react-router-dom';

const LINKS = [
  ['/', 'Home'],
  ['/aha', 'Hummingbird · AHA'],
  ['/dbo', 'Dung Beetle · DBO'],
  ['/lab', 'Simulation Lab'],
  ['/path', 'Path Planning'],
  ['/compare', 'Benchmarks'],
  ['/research', 'Research'],
] as const;

export default function Nav() {
  return (
    <header className="nav">
      <NavLink to="/" className="brand" aria-label="NATURA home">
        <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden>
          <path d="M5 22c5-13 15-15 22-15-3 8-9 17-22 15z" fill="var(--aha)" />
          <path d="M9 21c4-4 8-7 13-9" stroke="#0b1620" strokeWidth="1.6" fill="none" />
        </svg>
        <span className="brand-name">NATURA</span>
        <span className="brand-sub">Nature-Inspired Computational Intelligence Lab</span>
      </NavLink>
      <nav aria-label="Main">
        {LINKS.map(([to, label]) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
            {label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
