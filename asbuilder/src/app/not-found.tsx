export default function NotFound() {
  return (
    <div className="app">
      <aside className="side"><a className="sidelogo" href="/asbuilder"><img className="logo" src="/asbuilder/logo.webp" alt="ASBuilder" /></a></aside>
      <div className="col">
        <main className="view">
          <div className="notfound">
            <h1>Not found</h1>
            <p>This page or build was removed, hidden by its owner, or the link is wrong.</p>
            <a className="btn primary" href="/asbuilder">Open the planner</a>
          </div>
        </main>
      </div>
    </div>
  );
}
