export function MemberHotlineNotice({
  title,
  body,
  testId,
}: Readonly<{ title: string; body: string; testId: string }>) {
  return (
    <section
      className="space-y-2 rounded-[var(--radius-panel)] border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))] p-5"
      data-testid={testId}
    >
      <h2>{title}</h2>
      <p>{body}</p>
    </section>
  );
}
