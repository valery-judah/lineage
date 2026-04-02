export function Card({ title, items }: Props) {
  return (
    <div className="card">
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>{item.label}</li>
        ))}
      </ul>
    </div>
  );
}
