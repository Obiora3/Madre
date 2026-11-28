import { Link } from "react-router";
import { EmptyState } from "../components/ui.jsx";

export function NotFound() {
  return (
    <EmptyState title="Page not found" action={<Link to="/" className="font-medium text-accent">Go home</Link>}>
      That link doesn't point to anything in Madre.
    </EmptyState>
  );
}
