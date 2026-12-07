// src/plugin-host/RecipeRegistry.ts
import { nanoid } from 'nanoid';

import { getStoredSetting } from '../config';
import { normalizeRecipeCategory } from './recipeCategory';
import type { DockerMode, Recipe, RecipeVersion, RegistryEntry } from './types';

interface RegistryIndex {
	version: string;
	categories: Array<{ id: string; recipes: RegistryEntry[] }>;
}

function normalizeVersions(entry: RegistryEntry): RecipeVersion[] {
	if (Array.isArray(entry.versions) && entry.versions.length > 0) {
		return entry.versions;
	}
	if (entry.manifestUrl) {
		return [{ version: entry.version ?? '', manifestUrl: entry.manifestUrl }];
	}
	return [];
}

class RecipeRegistry {
	private baseUrl: string | null = null;
	private indexCache: RegistryEntry[] | null = null;
	private indexCacheKey: string | null = null;
	private pending: { key: string; promise: Promise<RegistryEntry[]> } | null = null;
	private lastAttempt = 0;
	private attemptedKey: string | null = null;
	private timer: ReturnType<typeof setInterval> | null = null;
	private error: string | null = null;

	private urls(): string[] {
		return [
			...new Set(
				this.getBaseUrl()
					.split(/[,\n]/)
					.map((url) => url.trim())
					.filter(Boolean),
			),
		];
	}

	snapshot() {
		const key = JSON.stringify(this.urls());
		return {
			entries: this.indexCacheKey === key ? this.indexCache ?? [] : [],
			refreshing: this.pending?.key === key,
			error: this.attemptedKey === key ? this.error : null,
		};
	}

	startUpdateChecks(): void {
		if (this.timer) return;
		const check = () => {
			const minutes = getStoredSetting<number>('recipeUpdateCheckMinutes');
			const key = JSON.stringify(this.urls());
			if (this.pending?.key === key) return;
			const changed = this.attemptedKey !== key;
			if (
				changed ||
				(minutes > 0 && Date.now() - this.lastAttempt >= minutes * 60_000)
			)
				void this.list(false).catch((error) =>
					console.warn('[RecipeRegistry] Update check failed:', error),
				);
		};
		check();
		// Read the current account's settings, including changes made through the CLI.
		this.timer = setInterval(check, 5000);
	}

	setBaseUrl(url: string): void {
		if (url !== this.baseUrl) {
			this.baseUrl = url;
			this.indexCache = null;
		}
	}

	private getBaseUrl(): string {
		return this.baseUrl ?? getStoredSetting<string>('recipeRegistryUrl');
	}

	clearCache(): void {
		this.indexCache = null;
	}

	async list(useCache = true): Promise<RegistryEntry[]> {
		const urls = this.urls();
		const key = JSON.stringify(urls);
		if (this.pending?.key === key) return this.pending.promise;
		if (useCache && this.indexCacheKey === key && this.indexCache)
			return this.indexCache;
		this.attemptedKey = key;
		this.lastAttempt = Date.now();
		const promise = this.fetchEntries(urls)
			.then(({ entries, partial }) => {
				if (
					JSON.stringify(this.urls()) === key &&
					this.pending?.promise === promise
				) {
					this.indexCache = entries;
					this.indexCacheKey = key;
					this.error = partial ? 'Some recipe registries are unavailable' : null;
				}
				return entries;
			})
			.catch((error: unknown) => {
				if (this.pending?.promise === promise)
					this.error = error instanceof Error ? error.message : String(error);
				throw error;
			})
			.finally(() => {
				if (this.pending?.promise === promise) this.pending = null;
			});
		this.pending = { key, promise };
		return promise;
	}

	private async fetchEntries(
		urls: string[],
	): Promise<{ entries: RegistryEntry[]; partial: boolean }> {
		if (!urls.length) return { entries: [], partial: false };
		const responses = await Promise.allSettled(
			urls.map((url) => this.fetchIndex(url)),
		);
		const entries = new Map<string, RegistryEntry>();
		let successes = 0;
		for (const response of responses) {
			if (response.status === 'rejected') {
				console.warn('[RecipeRegistry] Registry unavailable:', response.reason);
				continue;
			}
			successes++;
			// The first configured registry owns a given recipe ID.
			for (const entry of response.value)
				if (!entries.has(entry.id)) entries.set(entry.id, entry);
		}
		if (!successes)
			throw new Error('No configured recipe registry is reachable');
		return { entries: [...entries.values()], partial: successes !== urls.length };
	}

	private async fetchIndex(url: string): Promise<RegistryEntry[]> {
		const response = await fetch(url, {
			cache: 'no-cache',
			signal: AbortSignal.timeout(20_000),
		});
		if (!response.ok) throw new Error(`Registry returned ${response.status}`);
		const data = (await response.json()) as RegistryIndex;
		return Array.isArray(data.categories)
			? data.categories.flatMap((category) =>
					(category.recipes ?? []).map((entry) => {
						const versions = normalizeVersions(entry);
						return {
							id: entry.id,
							type: entry.type,
							name: entry.name,
							icon: entry.icon,
							iconUrl: entry.iconUrl,
							category: normalizeRecipeCategory(entry.category),
							version: entry.version ?? versions[0]?.version,
							description: entry.description,
							tags: entry.tags ?? [],
							...(typeof entry.protocol === 'string'
								? { protocol: entry.protocol }
								: {}),
							...(Array.isArray(entry.providers)
								? { providers: entry.providers }
								: {}),
							...(Array.isArray(entry.members)
								? { members: entry.members }
								: {}),
							manifestUrl: entry.manifestUrl ?? versions[0]?.manifestUrl,
							versions,
						};
					}),
				)
			: [];
	}

	async fetchRecipe(entry: RegistryEntry, version?: string, includeAssets = true): Promise<Recipe> {
		const selected = version
			? normalizeVersions(entry).find((item) => item.version === version)
			: null;
		if (version && !selected)
			throw new Error(`Recipe version not found: ${entry.id}@${version}`);
		const manifestUrl = selected?.manifestUrl ?? entry.manifestUrl;
		const response = await fetch(manifestUrl, {
			cache: 'no-cache',
			signal: AbortSignal.timeout(30_000),
		});
		if (!response.ok) {
			throw new Error(`Could not fetch "${entry.name}" (${response.status})`);
		}
		const manifest = (await response.json()) as Recipe;
		if (
			(manifest.id && manifest.id !== entry.id) ||
			manifest.type !== entry.type
		)
			throw new Error(
				'Manifest does not match registry recipe identity or type',
			);
		const recipe: Recipe = {
			...manifest,
			id: manifest.id || entry.id || nanoid(),
			category:
				normalizeRecipeCategory(manifest.category) ??
				(version && version !== entry.version
					? undefined
					: normalizeRecipeCategory(entry.category)),
			icon: manifest.icon ?? entry.icon,
			iconUrl: manifest.iconUrl ?? entry.iconUrl,
			version: manifest.version ?? version ?? entry.version,
			source: 'registry',
		};
		recipe.sourceUrl = manifestUrl.replace(/[^/]*$/, '');
		if (includeAssets) await this.hydrateRecipe(recipe);
		return recipe;
	}

	async hydrateRecipe(recipe: Recipe, includeDockerfiles = true): Promise<void> {
		await this.inlineIcon(recipe);
		if (includeDockerfiles) await this.inlineDockerfiles(recipe);
	}

	private resolveSource(recipe: Recipe, value: string): string {
		if (/^https?:\/\//i.test(value)) return value;
		const base = (recipe.sourceUrl ?? '').replace(/\/?$/, '/');
		return `${base}${value.replace(/^\.\//, '')}`;
	}

	private async inlineIcon(recipe: Recipe): Promise<void> {
		if (recipe.icon || !recipe.iconUrl) return;
		try {
			const iconUrl = this.resolveSource(recipe, recipe.iconUrl);
			const response = await fetch(iconUrl, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) });
			if (!response.ok) return;
			const type = response.headers.get('content-type') ?? '';
			if (type.includes('svg') || iconUrl.endsWith('.svg')) {
				recipe.icon = await response.text();
			} else {
				const buffer = await response.arrayBuffer();
				const base64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
				recipe.icon = `<img src="data:${type};base64,${base64}" alt="" />`;
			}
		} catch (error) {
			console.warn('[RecipeRegistry] Could not fetch icon:', error);
		}
	}

	async inlineDockerfiles(recipe: Recipe): Promise<void> {
		for (const mode of recipe.modes) {
			if (mode.kind !== 'docker') continue;
			const docker = mode as DockerMode;
			if (docker.dockerfile || !docker.dockerfileUrl) continue;
			const dockerfileUrl = this.resolveSource(recipe, docker.dockerfileUrl);
			const response = await fetch(dockerfileUrl, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) });
			if (!response.ok) {
				throw new Error(`Could not fetch Dockerfile (${response.status})`);
			}
			docker.dockerfile = await response.text();
		}
	}
}

export const recipeRegistry = new RecipeRegistry();
