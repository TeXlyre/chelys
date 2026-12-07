// src/components/plugin-host/RecipeBrowser.tsx
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { t } from '@/i18n';
import { usePluginHost } from '../../hooks/usePluginHost';
import { pluginTypeRegistry } from '../../plugin-host/PluginTypeRegistry';
import { recipeCategory } from '../../plugin-host/recipeCategory';
import { sanitizeIconMarkup } from '../../plugin-host/recipeIcon';
import type { RegistryEntry, RecipeVersion } from '../../plugin-host/types';
import IconButton from '@texlyre/components/common/IconButton';
import { RefreshIcon, SearchIcon } from '../common/Icons';

interface RecipeBrowserProps {
	category?: string;
	onDone: () => void;
}

const RECIPES_PER_PAGE = 12;

const loadEntryIcon = async (entry: RegistryEntry): Promise<string | null> => {
	let source = entry.icon ?? entry.iconUrl;

	if (!source && entry.manifestUrl) {
		const response = await fetch(entry.manifestUrl, { cache: 'force-cache' });
		if (!response.ok) return null;
		const manifest = (await response.json()) as {
			icon?: string;
			iconUrl?: string;
		};
		source = manifest.icon ?? manifest.iconUrl;
	}

	if (!source) return null;
	if (source.trimStart().startsWith('<')) return sanitizeIconMarkup(source);
	if (!/\.svg(\?|$)/i.test(source)) return source;

	const response = await fetch(source, { cache: 'force-cache' });
	return response.ok ? sanitizeIconMarkup(await response.text()) : source;
};

const RecipeBrowser: React.FC<RecipeBrowserProps> = ({
	category: fixedCategory,
	onDone,
}) => {
	const {
		registry,
		refreshRegistry,
		registryRefreshing: loadingRegistry,
		registryError: loadError,
		installFromRegistry,
		recipes,
		installedVersions,
	} = usePluginHost();
	const [installError, setInstallError] = useState<string | null>(null);
	const [installing, setInstalling] = useState<string | null>(null);
	const [query, setQuery] = useState('');
	const [category, setCategory] = useState('');
	const [currentPage, setCurrentPage] = useState(1);
	const [icons, setIcons] = useState<Record<string, string>>({});
	const [versions, setVersions] = useState<Record<string, string>>({});
	const resultsRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (resultsRef.current) resultsRef.current.scrollTop = 0;
	}, [currentPage, query, category]);

	const loadRegistry = () => refreshRegistry().catch(() => undefined);

	const entries = useMemo(() => {
		const registryIds = new Set(registry.map((entry) => entry.id));
		const local = recipes
			.filter((recipe) => !registryIds.has(recipe.id))
			.map((recipe) => ({
				id: recipe.id,
				type: recipe.type,
				name: recipe.name,
				category: recipe.category,
				description: recipe.notes,
				version: recipe.version,
				icon: recipe.icon,
				iconUrl: recipe.iconUrl,
				manifestUrl: '',
				tags: [] as string[],
				versions: undefined as RecipeVersion[] | undefined,
				local: true,
			}));
		return [...registry.map((entry) => ({ ...entry, local: false })), ...local];
	}, [registry, recipes]);

	const scopedEntries = useMemo(() => {
		if (fixedCategory)
			return entries.filter((entry) => entry.type === fixedCategory);
		const exclusiveTypes = new Set(pluginTypeRegistry.exclusiveTypes());
		return entries.filter((entry) => !exclusiveTypes.has(entry.type));
	}, [entries, fixedCategory]);

	const typeLabel = (type: string) =>
		pluginTypeRegistry.get(type)?.label ?? type;
	const categories = useMemo(
		() =>
			Array.from(
				new Set(scopedEntries.map((entry) => recipeCategory(entry, typeLabel))),
			).sort((a, b) => t(a).localeCompare(t(b))),
		[scopedEntries],
	);

	const filtered = useMemo(() => {
		const q = query.toLowerCase().trim();
		return scopedEntries.filter((entry) => {
			const matchesQuery =
				!q ||
				entry.name.toLowerCase().includes(q) ||
				(entry.description ?? '').toLowerCase().includes(q) ||
				recipeCategory(entry, typeLabel).toLowerCase().includes(q) ||
				t(recipeCategory(entry, typeLabel)).toLowerCase().includes(q) ||
				typeLabel(entry.type).toLowerCase().includes(q) ||
				(entry.tags ?? []).some((tag) => tag.toLowerCase().includes(q));
			return (
				matchesQuery &&
				(!category || recipeCategory(entry, typeLabel) === category)
			);
		});
	}, [scopedEntries, query, category]);

	useEffect(() => {
		if (category && !categories.includes(category)) setCategory('');
	}, [category, categories]);

	const totalPages = Math.max(1, Math.ceil(filtered.length / RECIPES_PER_PAGE));

	const paginated = useMemo(() => {
		const start = (currentPage - 1) * RECIPES_PER_PAGE;
		return filtered.slice(start, start + RECIPES_PER_PAGE);
	}, [filtered, currentPage]);

	useEffect(() => {
		if (currentPage > totalPages) setCurrentPage(1);
	}, [totalPages, currentPage]);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			for (const entry of paginated) {
				if (icons[entry.id]) continue;
				try {
					const icon = await loadEntryIcon(entry);
					if (icon && !cancelled) {
						setIcons((prev) => ({ ...prev, [entry.id]: icon }));
					}
				} catch {
					/* leave fallback */
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [paginated]);

	const handleInstall = async (entry: RegistryEntry, version?: string) => {
		if (installing || recipes.some((recipe) => recipe.id === entry.id)) return;
		setInstallError(null);
		setInstalling(entry.id);
		try {
			await installFromRegistry(entry, version || undefined);
			onDone();
		} catch (e) {
			setInstallError(
				e instanceof Error ? e.message : t('Could not add recipe'),
			);
		} finally {
			setInstalling(null);
		}
	};

	const handleSearchChange = (value: string) => {
		setQuery(value);
		setCurrentPage(1);
	};

	const handleCategoryChange = (value: string) => {
		setCategory(value);
		setCurrentPage(1);
	};

	const goToPage = (page: number) => {
		if (page >= 1 && page <= totalPages) setCurrentPage(page);
	};

	const visiblePages = useMemo(() => {
		const maxVisible = 5;
		let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
		const end = Math.min(totalPages, start + maxVisible - 1);
		if (end - start + 1 < maxVisible) start = Math.max(1, end - maxVisible + 1);
		const pages: number[] = [];
		for (let i = start; i <= end; i++) pages.push(i);
		return pages;
	}, [currentPage, totalPages]);

	const startItem =
		filtered.length === 0 ? 0 : (currentPage - 1) * RECIPES_PER_PAGE + 1;
	const endItem = Math.min(currentPage * RECIPES_PER_PAGE, filtered.length);

	return (
		<div className='recipe-browser'>
			<div className='recipe-browser-header'>
				<h3>
					{fixedCategory
						? t('Browse {category} recipes', {
								category: t(typeLabel(fixedCategory)),
							})
						: t('Browse recipes')}
				</h3>
				<button type='button' className='button action-button' onClick={onDone}>
					{t('Back')}
				</button>
			</div>

			<div className='recipe-browser-controls'>
				<div className='recipe-search ui-search-field'>
					<SearchIcon />
					<input
						type='text'
						value={query}
						onChange={(e) => handleSearchChange(e.target.value)}
						placeholder={t('Search recipes…')}
						aria-label={t('Search recipes…')}
						className='ui-field-control ui-search-control'
					/>
					{query && (
						<button
							type='button'
							aria-label={t('Clear search')}
							className='ui-search-clear'
							onClick={() => handleSearchChange('')}
							title={t('Clear search')}
						>
							<span aria-hidden='true'>×</span>
						</button>
					)}
				</div>
				<IconButton
					icon={
						loadingRegistry ? (
							<span className='loading-spinner inline' />
						) : (
							<RefreshIcon />
						)
					}
					label={t('Refresh registries')}
					tooltip={t('Refresh recipe registries and check for updates.')}
					disabled={loadingRegistry}
					onClick={() => void loadRegistry()}
				/>
				{categories.length > 1 && (
					<select
						aria-label={t('Category')}
						value={category}
						onChange={(e) => handleCategoryChange(e.target.value)}
					>
						<option value=''>{t('All Categories')}</option>
						{categories.map((label) => (
							<option key={label} value={label}>
								{t(label)}
							</option>
						))}
					</select>
				)}
			</div>

			<div ref={resultsRef} className='recipe-browser-results'>
				{loadError && (
					<div className='recipe-error' role='alert'>
						<p>
							{t('Could not load registry')}: {t(loadError)}
						</p>
						<button
							type='button'
							className='button action-button'
							disabled={loadingRegistry}
							onClick={() => void loadRegistry()}
						>
							{t('Retry')}
						</button>
						{entries.some((entry) => entry.local) && (
							<small>
								{t(
									'Locally added recipes remain visible even if the online registry is unavailable.',
								)}
							</small>
						)}
					</div>
				)}
				{installError && <div className='recipe-error'>{t(installError)}</div>}

				{loadingRegistry && filtered.length === 0 && (
					<p className='loading' role='status'>{t('Loading recipes…')}</p>
				)}
				{!loadError && !loadingRegistry && filtered.length === 0 && (
					<p className='no-recipes'>
						{registry.length === 0
							? t('No recipes available.')
							: t('No recipes match your search.')}
					</p>
				)}

				{paginated.map((entry) => {
					const registered = recipes.find((recipe) => recipe.id === entry.id);
					const selectedVersion =
						entry.versions?.find((v) => v.version === versions[entry.id])
							?.version ?? entry.versions?.[0]?.version ?? entry.version;
					const installed = Object.hasOwn(installedVersions, entry.id);
					const installedVersion = installedVersions[entry.id];
					const selectedInstalled =
						installed &&
						!!selectedVersion &&
						installedVersion === selectedVersion;
					const resolved = icons[entry.id] ?? entry.icon ?? entry.iconUrl;
					const isMarkup = !!resolved && resolved.trimStart().startsWith('<');
					const icon = resolved ?? pluginTypeRegistry.get(entry.type)?.icon;
					return (
						<div key={entry.id} className='recipe-card'>
							<div className='recipe-card-main'>
								<div className='recipe-card-info'>
									{isMarkup ? (
										<span
											className='recipe-icon'
											aria-hidden='true'
											dangerouslySetInnerHTML={{
												__html: sanitizeIconMarkup(icon ?? ''),
											}}
										/>
									) : resolved ? (
										<span className='recipe-icon' aria-hidden='true'>
											<img src={resolved} alt='' />
										</span>
									) : (
										<span
											className='recipe-icon'
											aria-hidden='true'
											dangerouslySetInnerHTML={{
												__html: sanitizeIconMarkup(icon ?? ''),
											}}
										/>
									)}
									<span className='recipe-name'>{entry.name}</span>
									{entry.version && (
										<span className='recipe-version-badge'>
											{t('Latest: v{version}', { version: entry.version })}
										</span>
									)}
									<span className='recipe-type-badge'>
										{t(recipeCategory(entry, typeLabel))}
									</span>
									{registered?.version &&
										registered.version !== installedVersion && (
											<span className='recipe-version-badge'>
												{t('Added: v{version}', { version: registered.version })}
											</span>
										)}
									{installed && (
										<span className='recipe-state recipe-state-installed'>
											{installedVersion
												? t('Installed: v{version}', { version: installedVersion })
												: t('Installed')}
										</span>
									)}
									{entry.local && (
										<span className='recipe-version-badge'>{t('Local')}</span>
									)}
								</div>
							</div>

							{entry.description && (
								<p className='recipe-browser-description'>
									{t(entry.description)}
								</p>
							)}

							{entry.tags && entry.tags.length > 0 && (
								<div className='recipe-browser-tags'>
									{entry.tags.map((tag) => (
										<span key={tag} className='recipe-browser-tag'>
											{t(tag)}
										</span>
									))}
								</div>
							)}

							<div className='recipe-actions'>
								<button
									type='button'
									className={`button action-button${registered ? '' : ' primary'}`}
									disabled={!!registered || !!installing}
									onClick={() => void handleInstall(entry, selectedVersion)}
								>
									{installing === entry.id ? (
										<>
											<span className='loading-spinner inline' />
											{t('Adding...')}
										</>
									) : selectedInstalled ? (
										t('Installed')
									) : registered ? (
										t(entry.local ? 'Available locally' : 'Already added')
									) : (
										t('Add recipe')
									)}
								</button>
								{entry.versions && entry.versions.length > 1 && (
									<select
										className='recipe-version-select'
										value={selectedVersion}
										disabled={installing === entry.id}
										onChange={(e) =>
											setVersions((prev) => ({
												...prev,
												[entry.id]: e.target.value,
											}))
										}
									>
										{entry.versions.map((v) => (
											<option key={v.version} value={v.version}>
												v{v.version}
											</option>
										))}
									</select>
								)}
							</div>
						</div>
					);
				})}
			</div>

			{totalPages > 1 && (
				<div className='recipe-pagination ui-pagination'>
					<div className='pagination-info'>
						{t('Showing {startItem}-{endItem} of {count}', {
							startItem,
							endItem,
							count: filtered.length,
						})}
					</div>
					<div className='pagination-controls ui-actions'>
						<button
							type='button'
							className='pagination-button'
							onClick={() => goToPage(currentPage - 1)}
							disabled={currentPage === 1}
						>
							{t('← Prev')}
						</button>
						{currentPage > 2 && (
							<>
								<button
									type='button'
									className='pagination-button'
									onClick={() => goToPage(1)}
								>
									1
								</button>
								{currentPage > 3 && (
									<span className='pagination-ellipsis'>{t('...')}</span>
								)}
							</>
						)}
						{visiblePages.map((page) => (
							<button
								type='button'
								key={page}
								className={`pagination-button ${page === currentPage ? 'active' : ''}`}
								onClick={() => goToPage(page)}
							>
								{page}
							</button>
						))}
						{currentPage < totalPages - 1 && (
							<>
								{currentPage < totalPages - 2 && (
									<span className='pagination-ellipsis'>{t('...')}</span>
								)}
								<button
									type='button'
									className='pagination-button'
									onClick={() => goToPage(totalPages)}
								>
									{totalPages}
								</button>
							</>
						)}
						<button
							type='button'
							className='pagination-button'
							onClick={() => goToPage(currentPage + 1)}
							disabled={currentPage === totalPages}
						>
							{t('Next →')}
						</button>
					</div>
				</div>
			)}
		</div>
	);
};

export default RecipeBrowser;
