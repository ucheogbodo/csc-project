/** leaderboard.jsx: teams ranked by match wins (GET /api/leaderboard). */
import { Link } from "react-router-dom";
import { Empty, ErrorBox, Loading, useApi } from "./shared.jsx";

export function Leaderboard() {
    const { data, loading, error } = useApi("/leaderboard");
    const rows = data?.leaderboard || [];

    return (
        <section className="page">
            <header className="page-header"><div><p className="eyebrow">Rankings</p><h1>Leaderboard</h1></div></header>
            <ErrorBox error={error} />
            {loading && !data ? <Loading /> : rows.length === 0 ? (
                <Empty title="No teams yet">Teams appear here once they are created.</Empty>
            ) : (
                <div className="card">
                    <div className="table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th scope="col">Rank</th>
                                    <th scope="col">Team</th>
                                    <th scope="col" className="align-right">Played</th>
                                    <th scope="col" className="align-right">Wins</th>
                                    <th scope="col" className="align-right">Losses</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => (
                                    <tr key={r.teamId}>
                                        <td>{r.rank}</td>
                                        <td><Link to={`/teams/${r.teamId}`}>{r.name}</Link></td>
                                        <td className="align-right">{r.played}</td>
                                        <td className="align-right">{r.wins}</td>
                                        <td className="align-right">{r.losses}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </section>
    );
}
