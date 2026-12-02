/**
 * main.jsx: entry point. App shell (nav + routes), route protection,
 * the dashboard and the 404 page. Feature pages live in auth.jsx,
 * teams.jsx, tournaments.jsx and admin.jsx.
 */
import React, { useState } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider, Badge, Empty, ErrorBox, Loading, formatDate, useApi, useAuth } from "./shared.jsx";
import { Login, Register } from "./auth.jsx";
import { TeamDetail, TeamForm, Teams } from "./teams.jsx";
import { BracketPage, TournamentDetail, TournamentForm, Tournaments } from "./tournaments.jsx";
import { AdminUsers, AuditLog } from "./admin.jsx";
import { Leaderboard } from "./leaderboard.jsx";
import "./styles.css";

/**
 * Role-based routing: not logged in -> /login; wrong role -> "No access".
 * This only hides UI; the API enforces the same rules.
 */
function Protected({ roles, children }) {
    const { user, loading, hasRole } = useAuth();
    const location = useLocation();
    if (loading) return <Loading label="Checking your session" />;
    if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    if (roles && !hasRole(...roles)) {
        return (
            <section className="page narrow">
                <div className="card center">
                    <h1>No access</h1>
                    <p className="muted">This page needs the {roles.join(" or ")} role.</p>
                    <Link className="btn" to="/dashboard">Back to dashboard</Link>
                </div>
            </section>
        );
    }
    return children;
}

/** Login/Register: logged-in users go to the dashboard. */
function GuestOnly({ children }) {
    const { user, loading } = useAuth();
    if (loading) return <Loading />;
    return user ? <Navigate to="/dashboard" replace /> : children;
}

/** Top navigation: only the links the current role can use. */
function NavBar() {
    const { user, logout, hasRole } = useAuth();
    const [open, setOpen] = useState(false);
    const navigate = useNavigate();
    const links = [
        ["/dashboard", "Dashboard"],
        ["/teams", "Teams"],
        ["/tournaments", "Tournaments"],
        ["/leaderboard", "Leaderboard"],
        ...(hasRole("admin") ? [["/admin/users", "Users"], ["/admin/audit", "Audit log"]] : [])
    ];
    return (
        <header className="navbar">
            <div className="navbar-inner">
                <Link to="/" className="brand"><span className="brand-mark" aria-hidden="true">◆</span> Clutch<span className="brand-accent">Arena</span></Link>
                {user && (
                    <>
                        <button className="nav-toggle" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(!open)}>
                            <span className="sr-only">Toggle navigation</span>☰
                        </button>
                        <nav id="main-nav" className={`nav-links ${open ? "open" : ""}`} aria-label="Main">
                            {links.map(([to, label]) => <NavLink key={to} to={to} onClick={() => setOpen(false)}>{label}</NavLink>)}
                        </nav>
                    </>
                )}
                <div className="nav-user">
                    {user ? (
                        <>
                            <span className="nav-name">{user.username} <span className={`role-chip role-${user.role}`}>{user.role}</span></span>
                            <button className="btn btn-ghost btn-sm" onClick={async () => { await logout(); navigate("/login"); }}>Log out</button>
                        </>
                    ) : (
                        <Link className="btn btn-sm" to="/register">Sign up</Link>
                    )}
                </div>
            </div>
        </header>
    );
}

/** Role-aware summary: my team, coached teams, things to review, live events. */
function Dashboard() {
    const { user, hasRole } = useAuth();
    const profile = useApi(`/users/${user.id}`);
    const tournaments = useApi("/tournaments");
    if (profile.loading && !profile.data) return <Loading />;

    const all = tournaments.data?.tournaments || [];
    const live = all.filter((t) => t.status === "in_progress");
    const open = all.filter((t) => t.status === "open");
    const toReview = open.filter((t) => t.pendingTeams > 0);
    const memberships = profile.data?.memberships || [];
    const team = memberships.find((m) => m.status === "accepted");
    const applications = memberships.filter((m) => m.status !== "accepted");
    const coached = profile.data?.coachedTeams || [];

    return (
        <section className="page">
            <header className="page-header"><div><p className="eyebrow">Dashboard</p><h1>Welcome back, {user.username}</h1></div></header>
            <ErrorBox error={profile.error || tournaments.error} />
            <div className="stat-row">
                <Stat label="Live tournaments" value={live.length} />
                <Stat label="Open for registration" value={open.length} />
                {hasRole("coach") && <Stat label="Teams you coach" value={coached.length} />}
                {hasRole("moderator") && <Stat label="Awaiting review" value={toReview.length} highlight={toReview.length > 0} />}
            </div>
            <div className="grid-2">
                <div className="card">
                    <h2>My team</h2>
                    {team
                        ? <p>You play for <Link to={`/teams/${team.teamId}`}>{team.teamName}</Link> as a <strong>{team.memberRole}</strong>.</p>
                        : <p className="muted">You're not on a team yet. <Link to="/teams">Browse teams</Link> to apply.</p>}
                    {applications.length > 0 && (
                        <>
                            <h3>Applications</h3>
                            <ul className="list">
                                {applications.map((m) => <li key={m.teamId}><Link to={`/teams/${m.teamId}`}>{m.teamName}</Link> <Badge status={m.status} /></li>)}
                            </ul>
                        </>
                    )}
                </div>
                {hasRole("coach") && (
                    <div className="card">
                        <div className="card-head"><h2>Teams you coach</h2><Link className="btn btn-sm" to="/teams/new">+ New team</Link></div>
                        {coached.length
                            ? <ul className="list">{coached.map((t) => <li key={t.id}><Link to={`/teams/${t.id}`}>{t.name}</Link></li>)}</ul>
                            : <Empty title="No teams yet">Create a team, then accept players who apply.</Empty>}
                    </div>
                )}
                {hasRole("moderator") && (
                    <div className="card">
                        <div className="card-head"><h2>Registrations to review</h2><Link className="btn btn-sm" to="/tournaments/new">+ New tournament</Link></div>
                        {toReview.length
                            ? <ul className="list">{toReview.map((t) => <li key={t.id}><Link to={`/tournaments/${t.id}`}>{t.name}</Link><span className="muted"> · {t.pendingTeams} pending</span></li>)}</ul>
                            : <p className="muted">Nothing waiting.</p>}
                    </div>
                )}
                <div className="card">
                    <h2>Live now</h2>
                    {live.length
                        ? <ul className="list">{live.map((t) => <li key={t.id}><Link to={`/tournaments/${t.id}/bracket`}>{t.name}</Link> <Badge status={t.status} /></li>)}</ul>
                        : <p className="muted">No tournaments are in progress.</p>}
                    {open.length > 0 && (
                        <>
                            <h3>Upcoming</h3>
                            <ul className="list">{open.map((t) => <li key={t.id}><Link to={`/tournaments/${t.id}`}>{t.name}</Link><span className="muted"> · {formatDate(t.startDate)}</span></li>)}</ul>
                        </>
                    )}
                </div>
            </div>
        </section>
    );
}

const Stat = ({ label, value, highlight }) => (
    <div className={`stat ${highlight ? "stat-highlight" : ""}`}><span className="stat-value">{value}</span><span className="stat-label">{label}</span></div>
);

const NotFound = () => (
    <section className="page narrow">
        <div className="card center"><h1>Page not found</h1><Link className="btn" to="/dashboard">Go to dashboard</Link></div>
    </section>
);

/** Site-wide footer with contact details (shown on every page). */
const CONTACT_EMAIL = "vs10876852@sju.edu";
const ContactUs = () => (
    <footer className="site-footer">
        <section className="contact" aria-labelledby="contact-title">
            <h2 id="contact-title">Contact Us</h2>
            <p>
                If you want to create a tournament, email here: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
            </p>
        </section>
    </footer>
);

function App() {
    const p = (el, roles) => <Protected roles={roles}>{el}</Protected>;
    return (
        <>
            <a href="#main" className="skip-link">Skip to content</a>
            <NavBar />
            <main id="main" tabIndex={-1}>
                <Routes>
                    <Route path="/" element={<Navigate to="/dashboard" replace />} />
                    <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
                    <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
                    <Route path="/dashboard" element={p(<Dashboard />)} />
                    <Route path="/teams" element={p(<Teams />)} />
                    <Route path="/teams/new" element={p(<TeamForm />, ["coach"])} />
                    <Route path="/teams/:id" element={p(<TeamDetail />)} />
                    <Route path="/teams/:id/edit" element={p(<TeamForm />, ["coach"])} />
                    <Route path="/tournaments" element={p(<Tournaments />)} />
                    <Route path="/tournaments/new" element={p(<TournamentForm />, ["moderator"])} />
                    <Route path="/tournaments/:id" element={p(<TournamentDetail />)} />
                    <Route path="/tournaments/:id/edit" element={p(<TournamentForm />, ["moderator"])} />
                    <Route path="/tournaments/:id/bracket" element={p(<BracketPage />)} />
                    <Route path="/leaderboard" element={p(<Leaderboard />)} />
                    <Route path="/admin/users" element={p(<AdminUsers />, ["admin"])} />
                    <Route path="/admin/audit" element={p(<AuditLog />, ["admin"])} />
                    <Route path="*" element={<NotFound />} />
                </Routes>
            </main>
            <ContactUs />
        </>
    );
}

ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
        <BrowserRouter>
            <AuthProvider>
                <App />
            </AuthProvider>
        </BrowserRouter>
    </React.StrictMode>
);
