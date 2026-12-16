const REJECTED_TEXTS = ['ghp_', 'github_pat_', '-----BEGIN', '/home/', '/Users/', '~/'];

export function findSecrets(snapshot: unknown): string[] {
  const found: string[] = [];
  collectRejected(snapshot, '$', found);
  return found;
}

function collectRejected(node: unknown, path: string, found: string[]): void {
  if (typeof node === 'string') {
    if (REJECTED_TEXTS.some((rejected) => node.includes(rejected))) found.push(path);
  } else if (Array.isArray(node)) {
    node.forEach((item, index) => {
      collectRejected(item, `${path}[${String(index)}]`, found);
    });
  } else if (typeof node === 'object' && node !== null) {
    for (const [key, value] of Object.entries(node)) {
      collectRejected(value, `${path}.${key}`, found);
    }
  }
}
