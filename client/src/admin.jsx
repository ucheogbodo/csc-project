/** admin.jsx: admin-only pages: users & roles, and the audit log. author: Vova Siedykh */
import { useEffect, useState } from "react";
import { ErrorBox, Field, Loading, Pagination, SuccessBox, api, formatDateTime, qs, useApi, useAuth, useForm } from "./shared.jsx";

const ROLES = ["player", "coach", "moderator", "admin"];

export function AdminUsers() {
    const { user: me } = useAuth();
    const [search, setSearch] = useState("");
    const [query, setQuery] = useState({ search: "", role: "", page: 1 });
    const [chosen, setChosen] = useState({}); // userId -> unsaved role
    const [notice, setNotice] = useState("");
    const [actionError, setActionError] = useState("");

    // Debounce the search box.
    useEffect(() => {
        const t = setTimeout(() => setQuery((q) => (q.search === search.trim() ? q : { ...q, search: search.trim(), page: 1 })), 300);
        return () => clearTimeout(t);
    }, [search]);

    const { data, loading, error, reload } = useApi(`/users${qs({ ...query, pageSize: 20 })}`);

    const saveRole = async (u) => {
        const role = chosen[u.id];
        if (!window.confirm(`Change ${u.username} from ${u.role} to ${role}?`)) return;
        setNotice("");
        setActionError("");
        try {
            await api.patch(`/users/${u.id}/role`, { role });
            setNotice(`${u.username} is now a ${role}.`);
            setChosen((c) => ({ ...c, [u.id]: undefined }));
            reload();
        } catch (e) {
            setActionError(e.message);
        }
    };

    return (
        <section className="page">
            <header className="page-header"><div><p className="eyebrow">Admin</p><h1>Users & roles</h1></div></header>
            <div className="toolbar">
                <div className="field inline">
                    <label htmlFor="user-search">Search</label>
                    <input id="user-search" type="search" placeholder="Username or email" value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)} />
                </div>
                <div className="field inline">
                    <label htmlFor="role-filter">Role</label>
                    <select id="role-filter" value={query.role} onChange={(e) => setQuery({ ...query, role: e.target.value, page: 1 })}>
                        <option value="">All roles</option>
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                </div>
            </div>
            <ErrorBox error={error || actionError} />
            <SuccessBox>{notice}</SuccessBox>
            {loading && !data ? <Loading /> : (
                <div className="card">
                    <div className="table-wrap">
                        <table>
                            <thead><tr><th scope="col">ID</th><th scope="col">Username</th><th scope="col">Email</th><th scope="col">Joined</th><th scope="col">Role</th></tr></thead>
                            <tbody>
                                {data?.users.map((u) => {
                                    const role = chosen[u.id] ?? u.role;
                                    const isMe = u.id === me.id;
                                    return (
                                        <tr key={u.id}>
                                            <td>{u.id}</td>
                                            <td>{u.username}{isMe && <span className="muted"> (you)</span>}</td>
                                            <td>{u.email}</td>
                                            <td className="nowrap">{formatDateTime(u.createdAt)}</td>
                                            <td>
                                                <div className="button-row">
                                                    <select aria-label={`Role for ${u.username}`} value={role} disabled={isMe} title={isMe ? "You cannot change your own role" : undefined}
                                                        onChange={(e) => setChosen((c) => ({ ...c, [u.id]: e.target.value }))}>
                                                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                                                    </select>
                                                    {role !== u.role && <button className="btn btn-sm" onClick={() => saveRole(u)}>Save</button>}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                                {data?.users.length === 0 && <tr><td colSpan={5} className="muted center">No users match.</td></tr>}
                            </tbody>
                        </table>
                    </div>
                    {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQuery({ ...query, page })} />}
                </div>
            )}
        </section>
    );
}

const EMPTY_FILTERS = { action: "", user: "", entityType: "", from: "", to: "" };

export function AuditLog() {
    const [filters, setFilters] = useState(EMPTY_FILTERS);
    const [page, setPage] = useState(1);
    const { data, loading, error } = useApi(`/audit${qs({ ...filters, page, pageSize: 25 })}`);
    const form = useForm(
        EMPTY_FILTERS,
        (v) => ({ to: v.from && v.to && v.to < v.from ? "End date is before start date" : "" }),
        async (v) => {
            setFilters({ ...v, action: v.action.trim(), user: v.user.trim() });
            setPage(1);
        }
    );

    return (
        <section className="page">
            <header className="page-header"><div><p className="eyebrow">Admin</p><h1>Audit log</h1></div></header>
            <form className="card filters" onSubmit={form.handleSubmit} noValidate>
                <Field form={form} name="action" label="Action" placeholder="e.g. team. or auth.login" maxLength={100} />
                <Field form={form} name="user" label="User" placeholder="username" maxLength={30} />
                <Field form={form} name="entityType" label="Entity" as="select">
                    <option value="">Any</option>
                    {["user", "team", "tournament", "match"].map((e) => <option key={e} value={e}>{e}</option>)}
                </Field>
                <Field form={form} name="from" label="From" type="date" />
                <Field form={form} name="to" label="To" type="date" />
                <div className="filter-actions">
                    <button type="submit" className="btn" disabled={!form.canSubmit}>Apply</button>
                    <button type="button" className="btn btn-ghost" onClick={() => { form.setValues(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setPage(1); }}>Reset</button>
                </div>
            </form>
            <ErrorBox error={error} />
            {loading && !data ? <Loading /> : (
                <div className="card">
                    <div className="table-wrap">
                        <table>
                            <thead><tr><th scope="col">When</th><th scope="col">User</th><th scope="col">Action</th><th scope="col">Entity</th><th scope="col">Details</th></tr></thead>
                            <tbody>
                                {data?.entries.map((e) => (
                                    <tr key={e.id}>
                                        <td className="nowrap">{formatDateTime(e.createdAt)}</td>
                                        <td>{e.username || <span className="muted">—</span>}</td>
                                        <td><code className="action-code">{e.action}</code></td>
                                        <td className="nowrap">{e.entityType ? `${e.entityType} #${e.entityId}` : "—"}</td>
                                        <td>
                                            <span className="details">
                                                {Object.entries(e.details || {}).map(([k, v]) => (
                                                    <span key={k} className="detail-chip"><span className="muted">{k}:</span> {typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
                                                ))}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                                {data?.entries.length === 0 && <tr><td colSpan={5} className="muted center">No entries match these filters.</td></tr>}
                            </tbody>
                        </table>
                    </div>
                    {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
                </div>
            )}
        </section>
    );
}
