/**
 * Client-side pre-check for a diagnostic target. This is a convenience only: the backend must
 * and will validate scope independently. Public addresses and very large ranges are refused
 * (AGENTS.md: never scan public ranges; keep scans bounded).
 */
export function validateTarget(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(v);
  if (!m) return 'Enter an IPv4 address or range, for example 192.168.1.0/24.';
  const o = m.slice(1, 5).map(Number);
  if (o.some((n) => n > 255)) return 'Each part of the address must be between 0 and 255.';
  const prefix = m[5] === undefined ? 32 : Number(m[5]);
  if (prefix < 16 || prefix > 32)
    return 'Use a prefix length between 16 and 32 to keep the test small.';
  const [a = 0, b = 0] = o;
  const isPrivate =
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254);
  return isPrivate
    ? null
    : 'Only private local addresses are allowed (10.x, 172.16–31.x, 192.168.x, 169.254.x). MeshOps does not test public addresses.';
}
