// Shared by the corporate checks: expected goals are read from the live route
// (/api/corp/verticals; needs the Dev Server), never written as literals.
const base = process.env.CORP_API_BASE || 'http://localhost:5000';
const response = await fetch(`${base}/api/corp/verticals`);
if (response.status !== 200) throw new Error(`/api/corp/verticals answered ${response.status}`);
export const corpRoute = await response.json();
export const routeGoal = name => corpRoute.verticals[name].goal_full_year;
