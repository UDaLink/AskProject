import { hueOf, initials } from '../lib/format';

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const hue = hueOf(name);
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.36)),
        background: `hsl(${hue} 62% 92%)`,
        color: `hsl(${hue} 58% 32%)`,
      }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ names, max = 5, size = 26 }: { names: string[]; max?: number; size?: number }) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <span className="avatar-stack">
      {shown.map((name, i) => (
        <span key={`${name}-${i}`} className="avatar-stack-item" title={name} style={{ marginLeft: i === 0 ? 0 : -8 }}>
          <Avatar name={name} size={size} />
        </span>
      ))}
      {rest > 0 ? (
        <span className="avatar-stack-more" style={{ width: size, height: size }}>
          +{rest}
        </span>
      ) : null}
    </span>
  );
}