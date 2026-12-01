/** Author: Vova Siedykh
 * shared.jsx: everything the pages share.
 *   api / qs            fetch wrapper for the Express API (sends the session cookie)
 *   AuthProvider/useAuth  who is logged in (restored from /api/auth/me on load)
 *   rules               client-side validation (the server validates again)
 *   useForm / useApi    form state and data-loading hooks
 *   Field, ErrorBox, …  small UI components
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

// ===========================================================================
// API
// ===========================================================================
export class ApiError extends Error {
    constructor(status, message, fields) {
        super(message);
        this.status = status;
        this.fields = fields;
    }
}

let onUnauthorized = null; // set by AuthProvider: a 401 logs the UI out

async function request(method, path, body) {
    let res;
    try {
        res = await fetch(`/api${path}`, {
            method,
            credentials: "include",
            headers: body !== undefined ? { "Content-Type": "application/json" } : {},
            body: body !== undefined ? JSON.stringify(body) : undefined
        });
    } catch {
        throw new ApiError(0, "Cannot reach the server. Is the API running?");
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
        if (res.status === 401 && !path.startsWith("/auth/")) onUnauthorized?.();
        throw new ApiError(res.status, data?.error || "Server error. Is the API running and connected to MySQL?", data?.fields);
    }
    return data;
}

export const api = {
    get: (path) => request("GET", path),
    post: (path, body = {}) => request("POST", path, body),
    patch: (path, body = {}) => request("PATCH", path, body),
    put: (path, body = {}) => request("PUT", path, body),
    del: (path) => request("DELETE", path)
};

/** { a: 1, b: "" } -> "?a=1" (empty values skipped). */
export function qs(params) {
    const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
    return s ? `?${s}` : "";
}

// ===========================================================================
// Auth
// ===========================================================================
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        api.get("/auth/me").then((d) => setUser(d.user)).catch(() => setUser(null)).finally(() => setLoading(false));
        onUnauthorized = () => setUser(null);
    }, []);

    const value = useMemo(
        () => ({
            user,
            loading,
            login: async (username, password) => setUser((await api.post("/auth/login", { username, password })).user),
            register: async (fields) => setUser((await api.post("/auth/register", fields)).user),
            logout: async () => {
                await api.post("/auth/logout").catch(() => {});
                setUser(null);
            },
            // Role check for UI. Admins pass every check. (The API enforces the real rules.)
            hasRole: (...roles) => !!user && (user.role === "admin" || roles.includes(user.role))
        }),
        [user, loading]
    );
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

// ===========================================================================
// Validation rules: each returns an error message, or "" when valid.
// ===========================================================================
const text = (v) => String(v ?? "").trim();

export function todayString() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const rules = {
    required: (v, label) => (text(v) ? "" : `${label} is required`),
    length: (v, min, max, label) =>
        !text(v) ? `${label} is required`
            : text(v).length < min ? `${label} must be at least ${min} characters`
            : text(v).length > max ? `${label} must be at most ${max} characters` : "",
    username: (v) => rules.length(v, 3, 30, "Username") || (/^[A-Za-z0-9_]+$/.test(text(v)) ? "" : "Use only letters, numbers and underscores"),
    email: (v) => (!text(v) ? "Email is required" : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text(v)) ? "" : "Enter a valid email address"),
    password: (v) =>
        !v ? "Password is required"
            : v.length < 8 ? "Password must be at least 8 characters"
            : v.length > 72 ? "Password must be at most 72 characters"
            : !/[A-Za-z]/.test(v) ? "Password must contain a letter"
            : !/[0-9]/.test(v) ? "Password must contain a number" : "",
    confirm: (v, original) => (!v ? "Please confirm your password" : v !== original ? "Passwords do not match" : ""),
    intRange: (v, min, max, label) =>
        !text(v) ? `${label} is required`
            : !/^-?\d+$/.test(text(v)) ? `${label} must be a whole number`
            : Number(v) < min || Number(v) > max ? `${label} must be between ${min} and ${max}` : "",
    futureDate: (v, label = "Date") =>
        !v ? `${label} is required`
            : !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)) ? `${label} is not a valid date`
            : v < todayString() ? `${label} cannot be in the past` : ""
};

// ===========================================================================
// Hooks
// ===========================================================================

/**
 * Form state. validate(values) -> { field: message }. Errors show once a field
 * is touched or after a submit attempt; server field errors show inline too.
 * Submit is disabled while invalid or submitting.
 */
export function useForm(initial, validate, onSubmit) {
    const [values, setValues] = useState(initial);
    const [touched, setTouched] = useState({});
    const [submitted, setSubmitted] = useState(false);
    const [serverErrors, setServerErrors] = useState({});
    const [formError, setFormError] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const errors = validate(values);
    const valid = Object.values(errors).every((e) => !e);
    const errorFor = (name) => ((touched[name] || submitted) && errors[name]) || serverErrors[name] || "";
    const setValue = useCallback((name, value) => {
        setValues((v) => ({ ...v, [name]: value }));
        setServerErrors((s) => ({ ...s, [name]: "" }));
    }, []);

    return {
        values, setValue, setValues, errorFor, valid, submitting, formError,
        canSubmit: valid && !submitting,
        /** Spread onto an <input>/<select>. */
        bind: (name) => ({
            id: name,
            name,
            value: values[name] ?? "",
            onChange: (e) => setValue(name, e.target.value),
            onBlur: () => setTouched((t) => ({ ...t, [name]: true })),
            "aria-invalid": errorFor(name) ? "true" : undefined,
            "aria-describedby": errorFor(name) ? `${name}-error` : undefined
        }),
        handleSubmit: async (e) => {
            e.preventDefault();
            setSubmitted(true);
            if (!valid || submitting) return;
            setSubmitting(true);
            setFormError("");
            try {
                await onSubmit(values);
            } catch (err) {
                setServerErrors(err.fields || {});
                setFormError(err.message);
            } finally {
                setSubmitting(false);
            }
        }
    };
}

/** GET `path` with loading/error state. reload() fetches again. */
export function useApi(path) {
    const [state, setState] = useState({ data: null, loading: true, error: null });
    const [version, setVersion] = useState(0);
    useEffect(() => {
        let live = true;
        setState((s) => ({ ...s, loading: true, error: null }));
        api.get(path)
            .then((data) => live && setState({ data, loading: false, error: null }))
            .catch((error) => live && setState((s) => ({ ...s, loading: false, error })));
        return () => { live = false; };
    }, [path, version]);
    return { ...state, reload: useCallback(() => setVersion((v) => v + 1), []) };
}

/**
 * For pages with action buttons: run(fn, successMessage) shows the result
 * and reloads. Returns { run, message, error }.
 */
export function useActions(reload) {
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const run = async (fn, success) => {
        setMessage("");
        setError("");
        try {
            await fn();
            if (success) setMessage(success);
            reload?.();
        } catch (e) {
            setError(e.message);
        }
    };
    return { run, message, error };
}

// ===========================================================================
// UI components
// ===========================================================================

/** Labeled input/select with its inline error. */
export function Field({ form, name, label, hint, as = "input", children, ...rest }) {
    const err = form.errorFor(name);
    return (
        <div className={`field ${err ? "has-error" : ""}`}>
            <label htmlFor={name}>{label}</label>
            {as === "select" ? <select {...form.bind(name)} {...rest}>{children}</select> : <input {...form.bind(name)} {...rest} />}
            {hint && !err && <small className="hint">{hint}</small>}
            {err && <small id={`${name}-error`} className="field-error" role="alert">{err}</small>}
        </div>
    );
}

export function SubmitButton({ form, children }) {
    return (
        <button type="submit" className="btn" disabled={!form.canSubmit}>
            {form.submitting ? "Saving…" : children}
        </button>
    );
}

export const ErrorBox = ({ error }) => (error ? <div className="alert alert-error" role="alert">{error.message || error}</div> : null);
export const SuccessBox = ({ children }) => (children ? <div className="alert alert-success" role="status">{children}</div> : null);
export const Loading = ({ label = "Loading" }) => (
    <div className="loading" role="status"><span className="spinner" aria-hidden="true" /> {label}…</div>
);
export const Empty = ({ title, children }) => (
    <div className="empty"><p className="empty-title">{title}</p>{children && <p className="muted">{children}</p>}</div>
);

const STATUS = { open: "Open", in_progress: "Live", completed: "Completed", pending: "Pending", accepted: "Accepted", approved: "Approved", rejected: "Rejected" };
export const Badge = ({ status }) => <span className={`badge badge-${status}`}>{STATUS[status] || status}</span>;

/** Button for an async action: busy state + optional confirm(). */
export function ActionButton({ onAction, confirm, className = "btn btn-sm", children, disabled, ...rest }) {
    const [busy, setBusy] = useState(false);
    const click = async () => {
        if (confirm && !window.confirm(confirm)) return;
        setBusy(true);
        try {
            await onAction();
        } finally {
            setBusy(false);
        }
    };
    return (
        <button type="button" className={className} {...rest} disabled={busy || disabled} onClick={click}>
            {busy ? "Working…" : children}
        </button>
    );
}

export function Pagination({ page, pageSize, total, onPage }) {
    const pages = Math.max(1, Math.ceil(total / pageSize));
    return (
        <nav className="pagination" aria-label="Pagination">
            <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Prev</button>
            <span className="muted">Page {page} of {pages} · {total} total</span>
            <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next →</button>
        </nav>
    );
}

/** YYYY-MM-DD -> "Mar 10, 2027" without time-zone shifts. */
export function formatDate(value) {
    if (!value) return "";
    const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
export const formatDateTime = (v) => (v ? new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");
export const initials = (name) => name.slice(0, 2).toUpperCase();
