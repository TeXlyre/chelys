// tests/unit/plugin-host/recipeVersion.test.ts
import { describe, expect, it } from 'vitest';
import { isNewerRecipeVersion } from '@src/plugin-host/recipeVersion';

describe('recipe upgrade ordering', () => {
	it.each([
		['0.115.0', '0.89.1', true],
		['19.0.0', '18.7.0', true],
		['18.7.0', '19.0.0', false],
		['v1.2.0', '1.2', false],
		['2.0.0', '2.0.0-rc.1', true],
		['2.0.0-rc.10', '2.0.0-rc.2', true],
		['2.0.0-rc.1', '2.0.0', false],
		['2.0.0+new', '2.0.0+old', false],
		['latest', 'stable', false],
	])('compares %s with %s', (candidate, current, expected) => {
		expect(isNewerRecipeVersion(candidate, current)).toBe(expected);
	});
});
