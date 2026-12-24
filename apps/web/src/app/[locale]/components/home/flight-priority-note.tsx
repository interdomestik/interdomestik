import { CircleAlert } from 'lucide-react';

type FlightPriorityNoteProps = Readonly<{
  body: string;
  emergency: string;
  expenses: string;
  title: string;
}>;

export function FlightPriorityNote(props: FlightPriorityNoteProps) {
  return (
    <aside className="mb-6 rounded-panel border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] p-4">
      <div className="flex gap-3">
        <CircleAlert
          aria-hidden="true"
          className="mt-0.5 h-6 w-6 shrink-0 text-warning-soft-foreground"
        />
        <div className="space-y-2 text-base leading-7">
          <h3 className="text-lg font-semibold">{props.title}</h3>
          <p>{props.body}</p>
          <p>{props.expenses}</p>
          <p className="font-semibold">{props.emergency}</p>
        </div>
      </div>
    </aside>
  );
}
