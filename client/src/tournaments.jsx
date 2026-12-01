/** Author: Vova Siedykh
 * tournaments.jsx: tournament list, detail (registrations, approvals, seeds,
 * bracket generation), create/edit form, and the visual bracket.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
    ActionButton, Badge, Empty, ErrorBox, Field, Loading, SubmitButton, SuccessBox,
    api, formatDate, qs, rules, todayString, useActions, useApi, useAuth, useForm
} from "./shared.jsx";

// ===========================================================================
// List
// ===========================================================================
export function Tournaments() {
    const { hasRole } = useAuth();
    const [status, setStatus] = useState("");
    const { data, loading, error } = useApi(`/tournaments${qs({ status })}`);
    const list = data?.tournaments || [];

    return (
        <section className="page">
            <header className="page-header">
                <div><p className="eyebrow">Tournaments</p><h1>Compete for the crown</h1></div>
                {hasRole("moderator") && <Link className="btn" to="/tournaments/new">+ New tournament</Link>}
            </header>
            <div className="tabs" role="group" aria-label="Filter by status">
                {[["", "All"], ["open", "Open"], ["in_progress", "Live"], ["completed", "Completed"]].map(([value, label]) => (
                    <button key={value} className={`tab ${status === value ? "active" : ""}`} aria-pressed={status === value} onClick={() => setStatus(value)}>{label}</button>
                ))}
            </div>
            <ErrorBox error={error} />
            {loading && !data ? <Loading /> : list.length === 0 ? <Empty title="No tournaments here yet" /> : (
                <div className="card-grid">
                    {list.map((t) => (
                        <Link key={t.id} to={`/tournaments/${t.id}`} className={`card card-link tournament-card status-${t.status}`}>
                            <div className="card-head"><Badge status={t.status} /><span className="muted small">{formatDate(t.startDate)}</span></div>
                            <h2>{t.name}</h2>
                            <p className="muted small">Single elimination · hosted by {t.createdBy}</p>
                            <div className="meter" aria-hidden="true"><span style={{ width: `${(t.approvedTeams / t.maxTeams) * 100}%` }} /></div>
                            <p className="small muted">
                                {t.approvedTeams}/{t.maxTeams} teams
                                {t.pendingTeams > 0 && hasRole("moderator") && <strong className="text-warn"> · {t.pendingTeams} pending</strong>}
                            </p>
                        </Link>
                    ))}
                </div>
            )}
        </section>
    );
}

// ===========================================================================
// Detail
// ===========================================================================
export function TournamentDetail() {
    const { id } = useParams();
    const { user, hasRole } = useAuth();
    const navigate = useNavigate();
    const { data, loading, error, reload } = useApi(`/tournaments/${id}`);
    const { run, message, error: actionError } = useActions(reload);

    if (loading && !data) return <Loading />;
    if (!data) return <section className="page"><ErrorBox error={error} /><Link to="/tournaments">← Back</Link></section>;

    const { tournament: t, teams, hasBracket, myEligibleTeams } = data;
    const url = `/tournaments/${t.id}`;
    const isMod = hasRole("moderator");
    const isOpen = t.status === "open";
    const approved = teams.filter((x) => x.status === "approved");
    const full = t.approvedTeams >= t.maxTeams;

    return (
        <section className="page">
            <Link to="/tournaments" className="back-link">← All tournaments</Link>
            <header className="page-header">
                <div>
                    <p className="eyebrow"><Badge status={t.status} /> · Single elimination</p>
                    <h1>{t.name}</h1>
                    <p className="muted">Starts {formatDate(t.startDate)} · {t.approvedTeams}/{t.maxTeams} teams · hosted by {t.createdBy}</p>
                </div>
                <div className="button-row">
                    {hasBracket && <Link className="btn" to={`${url}/bracket`}>View bracket</Link>}
                    {isMod && isOpen && <Link className="btn btn-ghost" to={`${url}/edit`}>Edit</Link>}
                    {isMod && (
                        <ActionButton className="btn btn-danger" confirm={`Delete ${t.name} and all of its matches?`}
                            onAction={() => run(async () => { await api.del(url); navigate("/tournaments"); })}>Delete</ActionButton>
                    )}
                </div>
            </header>
            <ErrorBox error={actionError} />
            <SuccessBox>{message}</SuccessBox>

            {hasRole("coach") && isOpen && (
                <RegisterTeam teams={myEligibleTeams} full={full}
                    onRegister={(teamId) => run(() => api.post(`${url}/teams`, { teamId: Number(teamId) }), "Registration submitted for review.")} />
            )}

            {isMod && isOpen && (
                <div className="card callout">
                    <div className="callout-row">
                        <div>
                            <h2>Bracket</h2>
                            <p className="muted small">
                                {approved.length < 2
                                    ? "Approve at least 2 teams to generate the bracket."
                                    : `${approved.length} approved teams. Byes fill up to the next power of two (top seeds get them). Generating closes registration.`}
                            </p>
                        </div>
                        <ActionButton className="btn" disabled={approved.length < 2} confirm="Generate the bracket now? Registration will close."
                            onAction={() => run(async () => { await api.post(`${url}/bracket/generate`); navigate(`${url}/bracket`); })}>Generate bracket</ActionButton>
                    </div>
                </div>
            )}

            <div className="card">
                <h2>Teams</h2>
                {teams.length === 0 ? <Empty title="No teams registered yet" /> : (
                    <div className="table-wrap">
                        <table>
                            <thead><tr><th scope="col">Seed</th><th scope="col">Team</th><th scope="col">Coach</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                            <tbody>
                                {teams.map((r) => (
                                    <tr key={r.teamId}>
                                        <td>{r.seed ? `#${r.seed}` : "—"}</td>
                                        <td><Link to={`/teams/${r.teamId}`}>{r.name}</Link></td>
                                        <td>{r.coach}</td>
                                        <td><Badge status={r.status} /></td>
                                        <td>
                                            <div className="button-row end">
                                                {isMod && isOpen && r.status !== "approved" && (
                                                    <ActionButton disabled={full} onAction={() => run(() => api.patch(`${url}/teams/${r.teamId}`, { status: "approved" }), `${r.name} approved.`)}>Approve</ActionButton>
                                                )}
                                                {isMod && isOpen && r.status !== "rejected" && (
                                                    <ActionButton className="btn btn-sm btn-danger" onAction={() => run(() => api.patch(`${url}/teams/${r.teamId}`, { status: "rejected" }), `${r.name} rejected.`)}>Reject</ActionButton>
                                                )}
                                                {!isMod && isOpen && r.coachId === user.id && (
                                                    <ActionButton className="btn btn-sm btn-ghost" confirm={`Withdraw ${r.name}?`} onAction={() => run(() => api.del(`${url}/teams/${r.teamId}`), "Registration withdrawn.")}>Withdraw</ActionButton>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {isMod && isOpen && approved.length > 0 && (
                <SeedEditor teams={approved} maxTeams={t.maxTeams} onSave={(seeds) => run(() => api.put(`${url}/seeds`, { seeds }), "Seeds saved.")} />
            )}
        </section>
    );
}

/** Coach picks one of their teams to register. */
function RegisterTeam({ teams, full, onRegister }) {
    const [teamId, setTeamId] = useState("");
    if (!teams.length) {
        return <div className="card callout"><p className="muted">All your teams are registered here, or you don't coach a team yet. <Link to="/teams/new">Create a team</Link></p></div>;
    }
    return (
        <form className="card callout" onSubmit={async (e) => { e.preventDefault(); await onRegister(teamId); setTeamId(""); }} noValidate>
            <h2>Register your team</h2>
            {full && <p className="text-warn small">This tournament is full.</p>}
            <div className="inline-form">
                <div className="field">
                    <label htmlFor="register-team">Team</label>
                    <select id="register-team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                        <option value="">Select a team…</option>
                        {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                    <small className="hint">A moderator approves each registration.</small>
                </div>
                <button className="btn" type="submit" disabled={!teamId || full}>Register</button>
            </div>
        </form>
    );
}

/** Moderator sets seeds for approved teams (blank = unseeded). */
function SeedEditor({ teams, maxTeams, onSave }) {
    const [seeds, setSeeds] = useState({});
    const savedKey = teams.map((t) => `${t.teamId}:${t.seed ?? ""}`).join(",");
    // Reset inputs only when the saved seeds change (not on every parent render).
    useEffect(() => {
        setSeeds(Object.fromEntries(teams.map((t) => [t.teamId, t.seed ? String(t.seed) : ""])));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedKey]);

    // Whole numbers 1..maxTeams, no duplicates.
    const errors = {};
    const used = new Set();
    for (const t of teams) {
        const v = (seeds[t.teamId] ?? "").trim();
        if (!v) continue;
        if (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > maxTeams) errors[t.teamId] = `1–${maxTeams}`;
        else if (used.has(v)) errors[t.teamId] = "Duplicate";
        else used.add(v);
    }
    const valid = Object.keys(errors).length === 0;

    return (
        <form className="card" noValidate onSubmit={(e) => {
            e.preventDefault();
            if (valid) onSave(teams.map((t) => ({ teamId: t.teamId, seed: seeds[t.teamId] ? Number(seeds[t.teamId]) : null })));
        }}>
            <h2>Seeding</h2>
            <p className="muted small">Seed 1 is the strongest. Unseeded teams go after seeded ones. Seeds 1 and 2 can only meet in the final.</p>
            <div className="seed-grid">
                {teams.map((t) => (
                    <div key={t.teamId} className={`field ${errors[t.teamId] ? "has-error" : ""}`}>
                        <label htmlFor={`seed-${t.teamId}`}>{t.name}</label>
                        <input id={`seed-${t.teamId}`} type="number" min={1} max={maxTeams} value={seeds[t.teamId] ?? ""}
                            onChange={(e) => setSeeds((s) => ({ ...s, [t.teamId]: e.target.value }))} aria-invalid={errors[t.teamId] ? "true" : undefined} />
                        {errors[t.teamId] && <small className="field-error" role="alert">{errors[t.teamId]}</small>}
                    </div>
                ))}
            </div>
            <button className="btn" type="submit" disabled={!valid}>Save seeds</button>
        </form>
    );
}

// ===========================================================================
// Create / edit form
// ===========================================================================
export function TournamentForm() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [original, setOriginal] = useState(null);
    const [loadError, setLoadError] = useState(null);
    const form = useForm(
        { name: "", startDate: "", maxTeams: "8" },
        (v) => ({
            name: rules.length(v.name, 3, 100, "Name"),
            // When editing, an unchanged start date is fine even if it has passed.
            startDate: original && v.startDate === original.startDate ? "" : rules.futureDate(v.startDate, "Start date"),
            maxTeams: rules.intRange(v.maxTeams, 2, 64, "Max teams")
        }),
        async (v) => {
            const body = { name: v.name.trim(), maxTeams: Number(v.maxTeams) };
            if (v.startDate !== original?.startDate) body.startDate = v.startDate;
            const { tournament } = id ? await api.patch(`/tournaments/${id}`, body) : await api.post("/tournaments", body);
            navigate(`/tournaments/${tournament.id}`);
        }
    );
    const { setValues } = form;

    useEffect(() => {
        if (!id) return;
        api.get(`/tournaments/${id}`)
            .then(({ tournament: t }) => {
                if (t.status !== "open") throw new Error("Only open tournaments can be edited.");
                setOriginal(t);
                setValues({ name: t.name, startDate: t.startDate, maxTeams: String(t.maxTeams) });
            })
            .catch(setLoadError);
    }, [id, setValues]);

    if (loadError) return <section className="page narrow"><ErrorBox error={loadError} /></section>;
    if (id && !original) return <Loading />;
    return (
        <section className="page narrow">
            <Link to={id ? `/tournaments/${id}` : "/tournaments"} className="back-link">← Back</Link>
            <form className="card" onSubmit={form.handleSubmit} noValidate>
                <h1>{id ? "Edit tournament" : "New tournament"}</h1>
                <ErrorBox error={form.formError} />
                <Field form={form} name="name" label="Tournament name" maxLength={100} autoFocus />
                <Field form={form} name="startDate" label="Start date" type="date" min={todayString()} />
                <Field form={form} name="maxTeams" label="Max teams" type="number" min={2} max={64} hint="Between 2 and 64. Format: single elimination." />
                <SubmitButton form={form}>{id ? "Save changes" : "Create tournament"}</SubmitButton>
            </form>
        </section>
    );
}

// ===========================================================================
// Bracket
// One column per round. Matches are grouped in pairs; CSS draws the lines
// from each pair to the match it feeds. Winners are highlighted, losers
// struck through; hovering/focusing a team highlights its path (the
// champion's path by default). Moderators enter scores inline.
// ===========================================================================
export function BracketPage() {
    const { id } = useParams();
    const { hasRole } = useAuth();
    const { data, loading, error, reload } = useApi(`/tournaments/${id}/bracket`);
    const [notice, setNotice] = useState("");
    const [hoverTeam, setHoverTeam] = useState(null);

    if (loading && !data) return <Loading />;
    if (!data) return <section className="page"><ErrorBox error={error} /></section>;

    const { tournament: t, rounds } = data;
    const final = rounds.at(-1)?.matches[0];
    const champion = final?.status === "completed" ? { id: final.winnerId, name: final.winnerId === final.team1Id ? final.team1Name : final.team2Name } : null;
    const editable = hasRole("moderator") && t.status === "in_progress";
    const focusTeam = hoverTeam ?? champion?.id;

    const submitResult = async (matchId, score1, score2) => {
        const { result } = await api.patch(`/matches/${matchId}/result`, { score1, score2 });
        setNotice(result.tournamentCompleted ? "Final recorded. The tournament is complete!" : "Result saved. The winner advances.");
        reload();
    };

    return (
        <section className="page wide">
            <Link to={`/tournaments/${t.id}`} className="back-link">← {t.name}</Link>
            <header className="page-header">
                <div>
                    <p className="eyebrow"><Badge status={t.status} /> · Bracket</p>
                    <h1>{t.name}</h1>
                    <p className="muted small">{editable && "Enter scores on any match where both teams are known (no ties). "}Hover over or focus a team to trace its path.</p>
                </div>
            </header>
            <SuccessBox>{notice}</SuccessBox>
            {champion && <div className="champion-banner" role="status"><span aria-hidden="true">🏆</span> Champion: <Link to={`/teams/${champion.id}`}>{champion.name}</Link></div>}

            {rounds.length === 0 ? <Empty title="No bracket yet">A moderator generates it once registrations are approved.</Empty> : (
                <div className="bracket-scroll" tabIndex={0} aria-label="Tournament bracket (scrolls horizontally)">
                    <div className="bracket" style={{ "--r1-count": rounds[0].matches.length }}>
                        {rounds.map((round) => (
                            <section className="round" key={round.round} aria-label={round.name}>
                                <h3 className="round-title">{round.name}</h3>
                                <div className="round-body">
                                    {pairs(round.matches).map((pair, i) => (
                                        <div className={`pair ${pair.length === 1 ? "single" : ""}`} key={i}>
                                            {pair.map((m) => (
                                                <div className="slot" key={m.id}>
                                                    <MatchCard match={m} focusTeam={focusTeam} onHover={setHoverTeam}
                                                        editable={editable && m.status === "scheduled" && m.team1Id && m.team2Id} onSubmit={submitResult} />
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </section>
                        ))}
                    </div>
                </div>
            )}
        </section>
    );
}

/** [a,b,c,d] -> [[a,b],[c,d]]; a lone final stays [[final]]. */
const pairs = (list) => (list.length === 1 ? [list] : list.flatMap((m, i) => (i % 2 ? [] : [list.slice(i, i + 2)])));

function MatchCard({ match: m, focusTeam, onHover, editable, onSubmit }) {
    const done = m.status === "completed";
    const onPath = focusTeam && (m.team1Id === focusTeam || m.team2Id === focusTeam);
    const row = (teamId, name, seed, score, placeholder) => {
        const won = done && teamId && teamId === m.winnerId;
        const lost = done && teamId && m.winnerId && teamId !== m.winnerId;
        return (
            <div className={["team-row", won && "winner", lost && "loser", !teamId && "empty", teamId && teamId === focusTeam && "focused"].filter(Boolean).join(" ")}
                tabIndex={teamId ? 0 : -1}
                onMouseEnter={() => teamId && onHover(teamId)} onMouseLeave={() => onHover(null)}
                onFocus={() => teamId && onHover(teamId)} onBlur={() => onHover(null)}>
                <span className="seed">{seed ?? ""}</span>
                <span className="team-name">{name || <em>{placeholder}</em>}{won && <span className="sr-only"> (winner)</span>}</span>
                <span className="score">{score ?? (won ? "✓" : "")}</span>
            </div>
        );
    };
    return (
        <article className={`match ${m.isBye ? "bye" : ""} ${onPath ? "on-path" : ""}`}>
            {row(m.team1Id, m.team1Name, m.team1Seed, m.score1, "TBD")}
            {row(m.team2Id, m.isBye ? null : m.team2Name, m.team2Seed, m.score2, m.isBye ? "BYE" : "TBD")}
            {editable && <ResultForm match={m} onSubmit={onSubmit} />}
        </article>
    );
}

/** Inline score entry: whole numbers 0–99, no ties. */
function ResultForm({ match, onSubmit }) {
    const [s1, setS1] = useState("");
    const [s2, setS2] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const e1 = rules.intRange(s1, 0, 99, "Score");
    const e2 = rules.intRange(s2, 0, 99, "Score");
    const tie = !e1 && !e2 && Number(s1) === Number(s2) ? "A match cannot end in a tie" : "";
    const shown = error || (s1 && e1) || (s2 && e2) || tie;

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
            await onSubmit(match.id, Number(s1), Number(s2));
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };
    return (
        <form className="result-form" onSubmit={submit} noValidate>
            <input aria-label={`Score for ${match.team1Name}`} type="number" min={0} max={99} value={s1} onChange={(e) => setS1(e.target.value)} placeholder="0" />
            <span aria-hidden="true">–</span>
            <input aria-label={`Score for ${match.team2Name}`} type="number" min={0} max={99} value={s2} onChange={(e) => setS2(e.target.value)} placeholder="0" />
            <button type="submit" className="btn btn-sm" disabled={!!(e1 || e2 || tie) || busy}>{busy ? "…" : "Save"}</button>
            {shown && <small className="field-error" role="alert">{shown}</small>}
        </form>
    );
}
