export function Card({ title, items, footer }: Props) {
  return (
    <div className="card">
      <header>
        <h2>{title}</h2>
      </header>
      <ul>
        {items.map((item) => (
          <li key={item.id} className={item.done ? 'done' : undefined}>
            {item.label}
          </li>
        ))}
      </ul>
      {footer && <footer>{footer}</footer>}
    </div>
  );
}
