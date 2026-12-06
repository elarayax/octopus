import { Button } from '../atoms';

export function NodeInfoCard({ code, onCopy }) {
  return (
    <section className="node-card" aria-label="ID de tu canal">
      <div>
        <strong>ID de tu canal</strong>
        <span className="node-card__code">{code || '—'}</span>
      </div>
      <Button variant="secondary" size="sm" disabled={!code} onClick={() => onCopy(code)}>
        Copiar ID
      </Button>
    </section>
  );
}
