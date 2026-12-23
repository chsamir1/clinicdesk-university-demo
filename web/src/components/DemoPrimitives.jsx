import { Card } from './shadcn/card.jsx';

/** Small, composable presentation primitives in the shadcn/ui style.
 * Keep semantics with the caller and use ClinicDesk's existing design tokens.
 */
export function DemoCard({ as: Tag = 'section', className = '', ...props }) {
  return <Card as={Tag} className={`demo-card ${className}`} {...props} />;
}

export function DemoBadge({ className = '', ...props }) {
  return <span className={`demo-badge ${className}`} {...props} />;
}
