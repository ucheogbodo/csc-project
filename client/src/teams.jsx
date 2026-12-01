/** Author: Vova Siedykh
teams.jsx: team list, team detail (roster, apply, coach controls), create/edit form. */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
    ActionButton, Badge, Empty, ErrorBox, Field, Loading, SubmitButton, SuccessBox,
    api, initials, qs, rules, useActions, useApi, useAuth, useForm
} from "./shared.jsx";

/** Wait until typing stops before searching. */
function useDebounced(value, ms = 300) {
    const [v, setV] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setV(value), ms);
        return () => clearTimeout(t);
    }, [value, ms]);
    return v;
}

export function Teams() {
    const { hasRole } = useAuth();
    const [search, setSearch] = useState("");
    const debounced = useDebounced(search.trim());
    const { data, loading, error } = useApi(`/teams${qs({ search: debounced })}`);
    const teams = data?.teams || [];

    return (
        <section className="page">
            <header className="page-header">
                <div><p className="eyebrow">Teams</p><h1>Find your squad</h1></div>
                {hasRole("coach") && <Link className="btn" to="/teams/new">+ New team</Link>}
            </header>
            <div className="toolbar">
                <label htmlFor="team-search" className="sr-only">Search teams</label>
                <input id="team-search" type="search" placeholder="Search teams…" value={search} maxLength={60} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <ErrorBox error={error} />
            {loading && !data ? <Loading /> : teams.length === 0 ? <Empty title="No teams found" /> : (
                <div className="card-grid">
                    {teams.map((t) => (
                        <Link key={t.id} to={`/teams/${t.id}`} className="card card-link team-card">
                            <span className="team-avatar" aria-hidden="true">{initials(t.name)}</span>
                            <div>
                                <h2>{t.name}</h2>
                                <p className="muted">Coach: {t.coach}</p>
                                <div className="meter" aria-hidden="true"><span style={{ width: `${(t.memberCount / t.maxRosterSize) * 100}%` }} /></div>
                                <p className="small muted">
                                    {t.memberCount}/{t.maxRosterSize} players{t.memberCount >= t.maxRosterSize && <strong className="text-warn"> · Full</strong>}
                                </p>
                            </div>
                        </Link>
                    ))}
                </div>
            )}
        </section>
    );
}

export function TeamDetail() {
    const { id } = useParams();
    const { user, hasRole } = useAuth();
    const navigate = useNavigate();
    const { data, loading, error, reload } = useApi(`/teams/${id}`);
    const { run, message, error: actionError } = useActions(reload);

    if (loading && !data) return <Loading />;
    if (!data) return <section className="page"><ErrorBox error={error} /><Link to="/teams">← Back to teams</Link></section>;

    const { team, members, myMembership: mine, canManage, tournaments } = data;
    const accepted = members.filter((m) => m.status === "accepted");
    const pending = members.filter((m) => m.status === "pending");
    const full = team.memberCount >= team.maxRosterSize;
    const url = `/teams/${team.id}`;

    return (
        <section className="page">
            <Link to="/teams" className="back-link">← All teams</Link>
            <header className="page-header">
                <div className="team-title">
                    <span className="team-avatar lg" aria-hidden="true">{initials(team.name)}</span>
                    <div>
                        <p className="eyebrow">Coached by {team.coach}</p>
                        <h1>{team.name}</h1>
                        <p className="muted">{team.memberCount}/{team.maxRosterSize} roster spots filled</p>
                    </div>
                </div>
                {canManage && (
                    <div className="button-row">
                        <Link className="btn btn-ghost" to={`${url}/edit`}>Edit team</Link>
                        <ActionButton className="btn btn-danger" confirm={`Delete ${team.name}? This cannot be undone.`}
                            onAction={() => run(async () => { await api.del(url); navigate("/teams"); })}>Delete</ActionButton>
                    </div>
                )}
            </header>
            <ErrorBox error={actionError} />
            <SuccessBox>{message}</SuccessBox>

            {/* Player: apply / withdraw / leave */}
            {!canManage && (
                <div className="card callout">
                    {mine ? (
                        <div className="callout-row">
                            <p>Your status: <Badge status={mine.status} />{mine.status === "accepted" && <> as a <strong>{mine.memberRole}</strong></>}</p>
                            {mine.status !== "rejected" && (
                                <ActionButton className="btn btn-ghost btn-sm" confirm={mine.status === "accepted" ? `Leave ${team.name}?` : "Withdraw your application?"}
                                    onAction={() => run(() => api.del(`${url}/apply`), mine.status === "accepted" ? "You left the team." : "Application withdrawn.")}>
                                    {mine.status === "accepted" ? "Leave team" : "Withdraw application"}
                                </ActionButton>
                            )}
                        </div>
                    ) : hasRole("player", "coach") ? (
                        <div className="callout-row">
                            <p>{full ? "This roster is full right now." : "Want to play for this team? Send an application to the coach."}</p>
                            <ActionButton className="btn" disabled={full} onAction={() => run(() => api.post(`${url}/apply`), "Application sent!")}>Apply to join</ActionButton>
                        </div>
                    ) : (
                        <p className="muted">Only players and coaches can apply to teams.</p>
                    )}
                </div>
            )}

            {/* Coach: review applications */}
            {canManage && (
                <div className="card">
                    <h2>Applications {pending.length > 0 && <span className="count">{pending.length}</span>}</h2>
                    {pending.length === 0 ? <p className="muted">No pending applications.</p> : (
                        <ul className="row-list">
                            {pending.map((m) => (
                                <li key={m.userId}>
                                    <span className="player-name">{m.username}</span>
                                    <div className="button-row">
                                        <ActionButton disabled={full} onAction={() => run(() => api.patch(`${url}/members/${m.userId}`, { status: "accepted" }), `${m.username} accepted.`)}>Approve</ActionButton>
                                        <ActionButton className="btn btn-sm btn-danger" onAction={() => run(() => api.patch(`${url}/members/${m.userId}`, { status: "rejected" }), `${m.username} rejected.`)}>Reject</ActionButton>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                    {full && pending.length > 0 && <p className="small text-warn">The roster is full. Raise the limit or remove a player to approve more.</p>}
                </div>
            )}

            <div className="card">
                <h2>Roster</h2>
                {accepted.length === 0 ? <Empty title="No players yet" /> : (
                    <div className="table-wrap">
                        <table>
                            <thead><tr><th scope="col">Player</th><th scope="col">Role</th>{canManage && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
                            <tbody>
                                {accepted.map((m) => (
                                    <tr key={m.userId}>
                                        <td>{m.username}{m.userId === user.id && <span className="muted"> (you)</span>}</td>
                                        <td>
                                            {canManage ? (
                                                <select aria-label={`Role for ${m.username}`} value={m.memberRole}
                                                    onChange={(e) => run(() => api.patch(`${url}/members/${m.userId}/role`, { memberRole: e.target.value }), `${m.username} is now a ${e.target.value}.`)}>
                                                    <option value="starter">Starter</option>
                                                    <option value="substitute">Substitute</option>
                                                </select>
                                            ) : <span className={`pill pill-${m.memberRole}`}>{m.memberRole}</span>}
                                        </td>
                                        {canManage && (
                                            <td className="align-right">
                                                <ActionButton className="btn btn-sm btn-ghost" confirm={`Remove ${m.username} from the team?`}
                                                    onAction={() => run(() => api.del(`${url}/members/${m.userId}`), `${m.username} removed.`)}>Remove</ActionButton>
                                            </td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            <div className="card">
                <h2>Tournaments</h2>
                {tournaments.length === 0 ? <p className="muted">This team hasn't entered any tournaments.</p> : (
                    <ul className="list">
                        {tournaments.map((t) => (
                            <li key={t.id}><Link to={`/tournaments/${t.id}`}>{t.name}</Link> <Badge status={t.registrationStatus} />{t.seed && <span className="muted"> · Seed #{t.seed}</span>}</li>
                        ))}
                    </ul>
                )}
            </div>
        </section>
    );
}

/** /teams/new or /teams/:id/edit */
export function TeamForm() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [loadError, setLoadError] = useState(null);
    const [ready, setReady] = useState(!id);
    const form = useForm(
        { name: "", maxRosterSize: "7" },
        (v) => ({ name: rules.length(v.name, 3, 60, "Team name"), maxRosterSize: rules.intRange(v.maxRosterSize, 1, 15, "Roster size") }),
        async (v) => {
            const body = { name: v.name.trim(), maxRosterSize: Number(v.maxRosterSize) };
            const { team } = id ? await api.patch(`/teams/${id}`, body) : await api.post("/teams", body);
            navigate(`/teams/${team.id}`);
        }
    );
    const { setValues } = form;

    useEffect(() => {
        if (!id) return;
        api.get(`/teams/${id}`)
            .then((d) => {
                if (!d.canManage) throw new Error("Only this team's coach can edit it.");
                setValues({ name: d.team.name, maxRosterSize: String(d.team.maxRosterSize) });
                setReady(true);
            })
            .catch(setLoadError);
    }, [id, setValues]);

    if (loadError) return <section className="page narrow"><ErrorBox error={loadError} /></section>;
    if (!ready) return <Loading />;
    return (
        <section className="page narrow">
            <Link to={id ? `/teams/${id}` : "/teams"} className="back-link">← Back</Link>
            <form className="card" onSubmit={form.handleSubmit} noValidate>
                <h1>{id ? "Edit team" : "Create a team"}</h1>
                <ErrorBox error={form.formError} />
                <Field form={form} name="name" label="Team name" hint="3–60 characters, must be unique" maxLength={60} autoFocus />
                <Field form={form} name="maxRosterSize" label="Roster limit" type="number" min={1} max={15} hint="Between 1 and 15 players" />
                <SubmitButton form={form}>{id ? "Save changes" : "Create team"}</SubmitButton>
            </form>
        </section>
    );
}
