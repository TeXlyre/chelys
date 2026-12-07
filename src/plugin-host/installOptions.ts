// src/plugin-host/installOptions.ts
import {
	modeLabel,
	type DockerInstallSource,
	type InstallModeKind,
	type Recipe,
	type RecipeRuntimeState,
} from './types';
import { canBuildImage, canPullImage } from './variableResolution';

export interface InstallOption {
	id: string;
	mode: InstallModeKind;
	source?: DockerInstallSource;
	label: string;
}

/** The same choices for individual and bulk installation. */
export function recipeInstallOptions(recipe: Recipe): InstallOption[] {
	if (recipe.type === 'service')
		return [
			{ id: 'connect', mode: 'connect', label: 'Install member plugins' },
		];
	return recipe.modes.flatMap((mode): InstallOption[] => {
		if (mode.kind !== 'docker') {
			return [{ id: mode.kind, mode: mode.kind, label: modeLabel(mode.kind) }];
		}
		const options: InstallOption[] = [];
		if (canBuildImage(mode)) {
			options.push({
				id: 'docker-build',
				mode: 'docker',
				source: 'build',
				label: 'Container – build image locally',
			});
		}
		if (canPullImage(mode)) {
			options.push({
				id: 'docker-registry',
				mode: 'docker',
				source: 'registry',
				label: 'Container – pull image',
			});
		}
		return options;
	});
}

export interface InstallMethod {
	mode: InstallModeKind;
	source?: DockerInstallSource;
}

export interface RecipeUpdateOptions {
	options: InstallOption[];
	preferred: string | null;
}

/** Old pull-only records used the build pipeline to pull the image. */
export function installedMethodId(recipe: Recipe, record: InstallMethod): string {
	if (record.mode !== 'docker') return record.mode;
	const options = recipeInstallOptions(recipe);
	const pull = options.some((option) => option.id === 'docker-registry');
	const build = options.some((option) => option.id === 'docker-build');
	if (record.source === 'registry' || (pull && (!build || !record.source)))
		return 'docker-registry';
	return 'docker-build';
}

/** Resolve a new installation, preserving the legacy default (build if available). */
export function resolveInstallOption(
	recipe: Recipe,
	mode: InstallModeKind,
	source?: DockerInstallSource,
): InstallOption {
	const options = recipeInstallOptions(recipe).filter((option) => option.mode === mode);
	const option = source && mode === 'docker'
		? options.find((item) => item.source === source)
		: options[0];
	if (!option) throw Error('The requested installation method is not supported');
	return option;
}

/** Update choices always come from the target manifest, not the old recipe. */
export function recipeUpdateOptions(
	current: Recipe,
	target: Recipe,
	record?: InstallMethod,
): RecipeUpdateOptions {
	if (!record) return { options: [], preferred: null };
	const options = recipeInstallOptions(target);
	const previous = installedMethodId(current, record);
	return {
		options,
		preferred: options.some((option) => option.id === previous) ? previous : null,
	};
}

export function resolveUpdateOption(
	choices: RecipeUpdateOptions,
	mode?: InstallModeKind,
	source?: DockerInstallSource,
): InstallOption {
	if (source && mode !== 'docker') throw Error('Container source requires container mode');
	const options = mode
		? choices.options.filter((option) => option.mode === mode && (!source || option.source === source))
		: choices.options.filter((option) => option.id === choices.preferred);
	const option = options.find((item) => item.id === choices.preferred) ??
		(options.length === 1 ? options[0] : undefined);
	if (!option) {
		if (mode === 'docker' && options.length > 1)
			throw Error('Choose a container installation source.');
		if (!mode && choices.options.length)
			throw Error('The previous installation method is unavailable. Choose another method.');
		throw Error('The requested installation method is not supported');
	}
	return option;
}

export function canBulkInstall(
	recipe: Recipe,
	state: RecipeRuntimeState,
): boolean {
	return state === 'not-installed' && recipeInstallOptions(recipe).length > 0;
}

/** Count each supported method once per recipe; retain its actual install source. */
export function bulkInstallOptions(recipes: Recipe[]) {
	const groups = new Map<
		string,
		{
			id: string;
			label: string;
			targets: { recipe: Recipe; option: InstallOption }[];
		}
	>();
	for (const recipe of recipes) {
		for (const option of recipeInstallOptions(recipe)) {
			let group = groups.get(option.id);
			if (!group) {
				group = { id: option.id, label: option.label, targets: [] };
				groups.set(option.id, group);
			}
			if (!group.targets.some((target) => target.recipe.id === recipe.id))
				group.targets.push({ recipe, option });
		}
	}
	return ['docker-build', 'docker-registry', 'system', 'connect'].flatMap(
		(id) => {
			const group = groups.get(id);
			return group ? [group] : [];
		},
	);
}
