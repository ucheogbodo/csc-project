/** Author: Vova Siedykh
auth.jsx: Login and Register pages. */
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ErrorBox, Field, SubmitButton, rules, useAuth, useForm } from "./shared.jsx";

export function Login() {
    const { login } = useAuth();
    const navigate = useNavigate();
    const from = useLocation().state?.from || "/dashboard";
    const form = useForm(
        { username: "", password: "" },
        (v) => ({ username: rules.required(v.username, "Username or email"), password: rules.required(v.password, "Password") }),
        async (v) => {
            await login(v.username.trim(), v.password);
            navigate(from, { replace: true });
        }
    );

    return (
        <section className="page auth-page">
            <div className="auth-hero" aria-hidden="true">
                <p className="eyebrow">Season 2026</p>
                <p className="hero-line">Build the roster.<br />Run the bracket.<br /><span>Lift the trophy.</span></p>
            </div>
            <form className="card auth-card" onSubmit={form.handleSubmit} noValidate>
                <h1>Log in</h1>
                <ErrorBox error={form.formError} />
                <Field form={form} name="username" label="Username or email" autoComplete="username" autoFocus />
                <Field form={form} name="password" label="Password" type="password" autoComplete="current-password" />
                <SubmitButton form={form}>Log in</SubmitButton>
                <p className="muted small">New here? <Link to="/register">Create an account</Link></p>
            </form>
        </section>
    );
}

export function Register() {
    const { register } = useAuth();
    const navigate = useNavigate();
    const form = useForm(
        { username: "", email: "", password: "", confirmPassword: "", role: "player" },
        (v) => ({
            username: rules.username(v.username),
            email: rules.email(v.email),
            password: rules.password(v.password),
            confirmPassword: rules.confirm(v.confirmPassword, v.password)
        }),
        async (v) => {
            await register({ username: v.username.trim(), email: v.email.trim(), password: v.password, role: v.role });
            navigate("/dashboard", { replace: true });
        }
    );

    return (
        <section className="page narrow">
            <form className="card" onSubmit={form.handleSubmit} noValidate>
                <h1>Create your account</h1>
                <ErrorBox error={form.formError} />
                <Field form={form} name="username" label="Username" hint="3–30 letters, numbers or underscores" autoComplete="username" autoFocus />
                <Field form={form} name="email" label="Email" type="email" autoComplete="email" />
                <Field form={form} name="password" label="Password" type="password" hint="At least 8 characters, with a letter and a number" autoComplete="new-password" />
                <Field form={form} name="confirmPassword" label="Confirm password" type="password" autoComplete="new-password" />
                <fieldset className="field role-picker">
                    <legend>I am joining as a…</legend>
                    {[["player", "Player", "Apply to teams and compete"], ["coach", "Coach", "Create teams and enter tournaments"]].map(([value, label, desc]) => (
                        <label key={value} className={`role-option ${form.values.role === value ? "selected" : ""}`}>
                            <input type="radio" name="role" value={value} checked={form.values.role === value} onChange={() => form.setValue("role", value)} />
                            <span><strong>{label}</strong><small>{desc}</small></span>
                        </label>
                    ))}
                </fieldset>
                <SubmitButton form={form}>Create account</SubmitButton>
                <p className="muted small">Already have an account? <Link to="/login">Log in</Link></p>
            </form>
        </section>
    );
}
