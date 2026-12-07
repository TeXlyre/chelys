// src/plugin-host/recipeVersion.ts
/** Compare dotted numeric releases, including SemVer prereleases. Unknown schemes are not ordered. */
export function isNewerRecipeVersion(candidate: string, current: string): boolean {
	const parse = (version: string) => /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
	const a = parse(candidate);
	const b = parse(current);
	if (!a || !b) return false;
	const left = a[1].split('.').map(Number);
	const right = b[1].split('.').map(Number);
	for (let i = 0; i < Math.max(left.length, right.length); i++) {
		const delta = (left[i] ?? 0) - (right[i] ?? 0);
		if (delta) return delta > 0;
	}
	if (!a[2] || !b[2]) return !a[2] && !!b[2];
	const ap = a[2].split('.');
	const bp = b[2].split('.');
	for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
		const x = ap[i];
		const y = bp[i];
		if (x === y) continue;
		if (x === undefined || y === undefined) return y === undefined;
		const xn = /^\d+$/.test(x);
		const yn = /^\d+$/.test(y);
		if (xn && yn) { if (Number(x) !== Number(y)) return Number(x) > Number(y); continue; }
		if (xn !== yn) return yn;
		return x > y;
	}
	return false;
}
