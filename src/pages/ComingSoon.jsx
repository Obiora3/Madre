// Holds a place in the sample's navigation for screens built in a later V3 phase.
import { Link } from "react-router";
import { PageHeader } from "../components/ui.jsx";

export function ComingSoon({ title, subtitle, phase, children, icon: Icon }) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <section className="glass card flex flex-col items-center px-6 py-16 text-center">
        {Icon && (
          <span className="sq mb-4" style={{ width: 52, height: 52, borderRadius: 16, background: "var(--accent)" }}>
            <Icon className="ic" />
          </span>
        )}
        <h3 className="text-base font-semibold">Arrives in V3 phase {phase}</h3>
        <p className="mt-1 max-w-md text-muted">{children}</p>
        <Link to="/projects" className="btn mt-5">Go to Projects</Link>
      </section>
    </>
  );
}
