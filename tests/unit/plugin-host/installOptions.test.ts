// tests/unit/plugin-host/installOptions.test.ts
import { describe, expect, it } from 'vitest';
import { bulkInstallOptions, canBulkInstall, installedMethodId, recipeInstallOptions, recipeUpdateOptions, resolveInstallOption, resolveUpdateOption } from '@src/plugin-host/installOptions';
import type { Recipe, InstallMode, RecipeRuntimeState } from '@src/plugin-host/types';

const recipe = (...modes: InstallMode[]): Recipe => ({
	id: 'test', type: 'lsp', name: 'Test', env: {}, typeConfig: {}, modes,
});
const docker = { kind: 'docker' as const, image: 'ghcr.io/example/server:latest', buildSteps: [], runArgs: [] };
const system = { kind: 'system' as const, installSteps: [], runCommand: { command: 'server', args: [] } };
const connect = { kind: 'connect' as const };

describe('recipe installation choices', () => {
	it('offers both container sources when the recipe supports them', () => {
		const item = recipe({ ...docker, dockerfile: 'FROM scratch' }, system, connect);
		expect(recipeInstallOptions(item).map(({ id, mode, source }) => [id, mode, source])).toEqual([
			['docker-build', 'docker', 'build'], ['docker-registry', 'docker', 'registry'],
			['system', 'system', undefined], ['connect', 'connect', undefined],
		]);
		expect(canBulkInstall(item, 'not-installed')).toBe(true);
	});
	it('offers a single genuine pull method for a pull-only container', () => {
		expect(recipeInstallOptions(recipe(docker))).toEqual([
			{ id: 'docker-registry', mode: 'docker', source: 'registry', label: 'Container – pull image' },
		]);
	});
	it('does not offer a registry source for a local-only Dockerfile', () => {
		expect(recipeInstallOptions(recipe({ ...docker, image: 'local-server', dockerfile: 'FROM scratch' })).map((option) => option.id)).toEqual(['docker-build']);
	});
	it('excludes installed, active, failed and mode-less recipes from initial bulk installation', () => {
		const states: RecipeRuntimeState[] = ['installed', 'stopped', 'running', 'installing', 'starting', 'stopping', 'error'];
		for (const state of states) expect(canBulkInstall(recipe(system), state)).toBe(false);
		expect(canBulkInstall(recipe(), 'not-installed')).toBe(false);
		expect(canBulkInstall(recipe(connect), 'not-installed')).toBe(true);
	});
});

it('counts pull-only and dual-source recipes together under the same pull method', () => {
 const a = { ...recipe(docker, system), id: 'a' };
 const b = { ...recipe({ ...docker, dockerfile: 'FROM scratch' }, connect), id: 'b' };
 const groups = bulkInstallOptions([a, b]);
 expect(groups.map(g => [g.id, g.targets.length])).toEqual([['docker-build', 1], ['docker-registry', 2], ['system', 1], ['connect', 1]]);
 expect(groups[1].targets.map(t => t.option.source)).toEqual(['registry', 'registry']);
});


describe('recipe update installation choices', () => {
	const dual = recipe({ ...docker, dockerfile: 'FROM scratch' }, system);
	const pull = recipe(docker);
	const build = recipe({ ...docker, image: 'local-server', dockerfile: 'FROM scratch' });
	it('keeps the previous build or pull method by default', () => {
		for (const source of ['build', 'registry'] as const) {
			const choices = recipeUpdateOptions(dual, dual, { mode: 'docker', source });
			expect(resolveUpdateOption(choices).source).toBe(source);
		}
	});
	it('normalizes the legacy pull-only record before comparing with the target', () => {
		expect(installedMethodId(pull, { mode: 'docker', source: 'build' })).toBe('docker-registry');
		expect(resolveUpdateOption(recipeUpdateOptions(pull, dual, { mode: 'docker', source: 'build' })).source).toBe('registry');
		expect(resolveInstallOption(pull, 'docker').source).toBe('registry');
	});
	it('requires an explicit choice when even the only alternative is a different source', () => {
		for (const [current, target, oldSource, newSource] of [
			[build, pull, 'build', 'registry'],
			[pull, build, 'registry', 'build'],
		] as const) {
			const choices = recipeUpdateOptions(current, target, { mode: 'docker', source: oldSource });
			expect(choices.preferred).toBeNull();
			expect(() => resolveUpdateOption(choices)).toThrow('previous installation method');
			expect(() => resolveUpdateOption(choices, 'docker', oldSource)).toThrow('not supported');
			expect(resolveUpdateOption(choices, 'docker', newSource).source).toBe(newSource);
		}
	});
	it('supports a deliberate switch of mode but rejects unavailable alternatives', () => {
		const choices = recipeUpdateOptions(dual, dual, { mode: 'docker', source: 'registry' });
		expect(resolveUpdateOption(choices, 'system').mode).toBe('system');
		expect(resolveUpdateOption(choices, 'docker', 'build').source).toBe('build');
		expect(() => resolveUpdateOption(choices, 'connect')).toThrow('not supported');
		expect(() => resolveUpdateOption(choices, 'system', 'build')).toThrow('Container source');
		const switched = recipeUpdateOptions(dual, recipe(connect), { mode: 'system' });
		expect(switched.preferred).toBeNull();
		expect(resolveUpdateOption(switched, 'connect').mode).toBe('connect');
	});
	it('does not choose an installation when the recipe is only registered', () => {
		expect(recipeUpdateOptions(dual, dual)).toEqual({ options: [], preferred: null });
		expect(recipeUpdateOptions(dual, recipe(), { mode: 'system' })).toEqual({ options: [], preferred: null });
	});
	it('recognizes a custom local build pipeline without a Dockerfile field', () => {
		const steps = [{ label: 'Build', command: 'docker', args: ['build', '.'] }];
		expect(recipeInstallOptions(recipe({ ...docker, image: 'local-server', buildSteps: steps })).map((option) => option.id)).toEqual(['docker-build']);
	});
});
