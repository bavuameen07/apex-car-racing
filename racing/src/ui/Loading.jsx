export function Loading({ text = 'Loading' }) {
  return (
    <div className="loading">
      <div className="brand">
        <div className="mark" />
        <span>
          Apex <em>Velocity</em>
        </span>
      </div>
      <div className="bar-wrap">
        <i />
      </div>
      <div className="label">{text}</div>
    </div>
  );
}
