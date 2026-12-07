// src/components/plugin-host/RecipeList.tsx
import type React from 'react';
import { useCallback, useState, useEffect, useRef } from 'react';

import { t } from '@/i18n';
import { usePluginHost } from '../../hooks/usePluginHost';
import { recipeStateLabels } from '../../plugin-host/recipeStateLabels';
import { recipeCategory } from '../../plugin-host/recipeCategory';
import { pluginTypeRegistry } from '../../plugin-host/PluginTypeRegistry';
import {
	findMode,
	modeLabel,
	type DockerInstallSource,
	type InstallModeKind,
	type Recipe,
	type RecipeRuntimeState,
} from '../../plugin-host/types';
import IconButton from '@texlyre/components/common/IconButton';
import {
	CheckIcon,
	ChevronDownIcon,
	EditIcon,
	ImportIcon,
	PlusIcon,
	RefreshIcon,
	SearchIcon,
	SettingsIcon,
	TerminalIcon,
	TrashIcon,
	UninstallIcon,
} from '../common/Icons';
import RecipeBrowser from './RecipeBrowser';
import RecipeUpdateButton from './RecipeUpdateButton';
import RecipeInstallPicker from './RecipeInstallPicker';
import RecipeForm from './RecipeForm';
import RecipeImport from './RecipeImport';
import { localCommand } from '../../control/localClient';
import RecipeShareActions from './RecipeShareActions';
import RendezvousAvatars from './RendezvousAvatars';
import RecipeVariables from './RecipeVariables';
import {
	bulkInstallOptions,
	canBulkInstall,
	recipeInstallOptions,
	type InstallMethod,
} from '../../plugin-host/installOptions';
import PositionedDropdown from '@texlyre/components/common/PositionedDropdown';

interface RecipeListProps {
	category?: string;
	onBusyChange?: (busy: boolean) => void;
}

const RecipeList: React.FC<RecipeListProps> = ({ category, onBusyChange }) => {
	const {
		recipes,
		members,
		statuses,
		isReady,
		install,
		run,
		stop,
		cancelInstall,
		remove,
		uninstall,
		updatesAvailable,
		installedMethods,
		update,
		refreshRegistry,
		registryRefreshing,
		registryError,
	} = usePluginHost();

	const exclusiveTypes = new Set(pluginTypeRegistry.exclusiveTypes());
	const [functionalCategory, setFunctionalCategory] = useState('');
	const scopedRecipes = recipes.filter((r) =>
		category ? r.type === category : !exclusiveTypes.has(r.type),
	);
	const categoryOf = (recipe: Recipe) =>
		recipeCategory(
			recipe,
			(type) => pluginTypeRegistry.get(type)?.label ?? type,
		);
	const categories = [...new Set(scopedRecipes.map(categoryOf))].sort((a, b) =>
		t(a).localeCompare(t(b)),
	);
	const activeCategory = categories.includes(functionalCategory)
		? functionalCategory
		: '';
	const visibleRecipes = scopedRecipes.filter(
		(recipe) => !activeCategory || categoryOf(recipe) === activeCategory,
	);
	const [editing, setEditing] = useState<Recipe | 'new' | null>(null);
	const [editingView, setEditingView] = useState<'guided' | 'files'>('guided');
	const [expanded, setExpanded] = useState<string | null>(null);
	const [choosingMode, setChoosingMode] = useState<string | null>(null);
	const [bulkAnchor, setBulkAnchor] = useState<HTMLElement | null>(null);
	const [bulkRunning, setBulkRunning] = useState(false);
	const [bulkResult, setBulkResult] = useState('');
	const [checking, setChecking] = useState<string | null>(null);
	const [checkError, setCheckError] = useState('');
	const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
	const [pendingActions, setPendingActions] = useState<Set<string>>(new Set());
	const actionLock = useRef(new Set<string>());
	const perform = async (id: string, action: () => Promise<void>) => {
		if (actionLock.current.has(id)) return;
		actionLock.current.add(id);
		setPendingActions(new Set(actionLock.current));
		setActionErrors((prev) => ({ ...prev, [id]: '' }));
		try {
			await action();
		} catch (error) {
			setActionErrors((prev) => ({
				...prev,
				[id]: error instanceof Error ? error.message : String(error),
			}));
		} finally {
			actionLock.current.delete(id);
			setPendingActions(new Set(actionLock.current));
		}
	};
	const bulkLock = useRef(false);
	const latest = useRef({ recipes, statuses });
	latest.current = { recipes, statuses };
	const [browsing, setBrowsing] = useState(false);
	const [importing, setImporting] = useState(false);
	const [configuring, setConfiguring] = useState<Recipe | null>(null);
	const [selectionMode, setSelectionMode] = useState(false);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const listScrollTop = useRef(0);
	const restoreListScroll = useCallback((node: HTMLDivElement | null) => {
		if (node) node.scrollTop = listScrollTop.current;
	}, []);

	const busyView =
		editing !== null ||
		browsing ||
		importing ||
		configuring !== null ||
		bulkRunning;
	useEffect(() => {
		onBusyChange?.(busyView);
	}, [busyView, onBusyChange]);

	const toggleSelected = (id: string) => {
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const selectAll = () => {
		setSelected((prev) =>
			prev.size === visibleRecipes.length
				? new Set()
				: new Set(visibleRecipes.map((r) => r.id)),
		);
	};

	const exitSelection = () => {
		setBulkAnchor(null);
		setBulkResult('');
		setSelectionMode(false);
		setSelected(new Set());
	};

	const openEditor = (recipe: Recipe | 'new', view: 'guided' | 'files') => {
		setEditingView(view);
		setEditing(recipe);
	};

	const stateOf = (id: string) => statuses.get(id)?.state ?? 'not-installed';
	const selectedRecipes = visibleRecipes.filter((r) => selected.has(r.id));

	const runnable = selectedRecipes.filter((r) =>
		['installed', 'stopped'].includes(stateOf(r.id)),
	);
	const stoppable = selectedRecipes.filter((r) => stateOf(r.id) === 'running');
	const installable = selectedRecipes.filter((r) =>
		canBulkInstall(r, stateOf(r.id)),
	);

	const runSelected = () => {
		for (const r of runnable) run(r.id);
	};
	const stopSelected = () => {
		for (const r of stoppable) stop(r.id);
	};
	const groups = bulkInstallOptions(installable);
	const installSelected = async (group: (typeof groups)[number]) => {
		if (bulkLock.current) return;
		bulkLock.current = true;
		setBulkAnchor(null);
		setChoosingMode(null);
		setBulkRunning(true);
		setBulkResult('');
		let installed = 0;
		const failed: string[] = [];
		try {
			for (const { recipe } of group.targets) {
				const current = latest.current.recipes.find(
					(item) => item.id === recipe.id,
				);
				const option =
					current &&
					recipeInstallOptions(current).find((item) => item.id === group.id);
				if (
					!current ||
					!option ||
					!canBulkInstall(
						current,
						latest.current.statuses.get(recipe.id)?.state ?? 'not-installed',
					)
				) {
					failed.push(recipe.name);
					continue;
				}
				try {
					await install(recipe.id, option.mode, option.source);
					installed++;
				} catch {
					failed.push(recipe.name);
				}
			}
		} finally {
			setBulkResult(
				`${t('Installed')} ${installed}/${group.targets.length}${failed.length ? ` · ${t('Failed or skipped')}: ${failed.join(', ')}` : ''}`,
			);
			setBulkRunning(false);
			bulkLock.current = false;
		}
	};

	if (!isReady) return <p className='loading'>{t('Loading recipes…')}</p>;

	if (browsing)
		return (
			<RecipeBrowser category={category} onDone={() => setBrowsing(false)} />
		);

	if (importing) {
		return (
			<RecipeImport
				category={category}
				onImported={(recipe) => {
					setImporting(false);
					openEditor(recipe, 'files');
				}}
				onCancel={() => setImporting(false)}
			/>
		);
	}

	if (configuring) {
		return (
			<RecipeVariables
				recipe={configuring}
				onDone={() => setConfiguring(null)}
			/>
		);
	}

	if (editing) {
		return (
			<RecipeForm
				recipe={editing === 'new' ? null : editing}
				category={category}
				initialView={editingView}
				onDone={() => setEditing(null)}
			/>
		);
	}

	return (
		<div
			className='recipe-list'
			ref={restoreListScroll}
			onScroll={(event) => {
				listScrollTop.current = event.currentTarget.scrollTop;
			}}
		>
			<div className='recipe-list-header'>
				<div className='recipe-list-actions'>
					<button
						type='button'
						className='button action-button primary'
						disabled={bulkRunning}
						onClick={() => setBrowsing(true)}
					>
						<SearchIcon />
						{t('Browse recipes')}
					</button>
					<button
						type='button'
						className='button action-button'
						disabled={bulkRunning}
						onClick={() => openEditor('new', 'guided')}
					>
						<PlusIcon />
						{t('Add recipe')}
					</button>
					<button
						type='button'
						className='button action-button'
						disabled={bulkRunning}
						onClick={() => setImporting(true)}
					>
						<ImportIcon />
						{t('Import recipe')}
					</button>
				</div>

				<div className='recipe-list-controls'>
					{categories.length > 1 && (
						<select
							className='ui-field-control recipe-category-filter'
							title={t('Filter by category')}
							aria-label={t('Category')}
							value={activeCategory}
							disabled={bulkRunning || selectionMode}
							onChange={(e) => {
								setFunctionalCategory(e.target.value);
								setSelected(new Set());
							}}
						>
							<option value=''>{t('All Categories')}</option>
							{categories.map((label) => (
								<option key={label} value={label}>
									{t(label)}
								</option>
							))}
						</select>
					)}
					<IconButton
						icon={registryRefreshing ? <span className='loading-spinner inline' /> : <RefreshIcon />}
						label={t('Refresh registries')}
						tooltip={t('Refresh recipe registries and check for updates.')}
						disabled={registryRefreshing || bulkRunning}
						onClick={() => void refreshRegistry().catch(() => undefined)}
					/>
					{!selectionMode ? (
						<IconButton
							icon={<CheckIcon />}
							label={t('Select recipes')}
							onClick={() => setSelectionMode(true)}
							disabled={visibleRecipes.length === 0}
						/>
					) : (
						<div className='recipe-selection-controls'>
							<button
								type='button'
								className='button secondary smaller'
								disabled={bulkRunning}
								onClick={selectAll}
							>
								{selected.size === visibleRecipes.length
									? t('Deselect All')
									: t('Select All')}
							</button>
							<button
								type='button'
								className='button primary smaller'
								onClick={runSelected}
								disabled={bulkRunning || runnable.length === 0}
							>
								{t('Run')} ({runnable.length})
							</button>
							<button
								type='button'
								className='button smaller'
								onClick={(event) =>
									setBulkAnchor(bulkAnchor ? null : event.currentTarget)
								}
								aria-expanded={!!bulkAnchor}
								disabled={bulkRunning || installable.length === 0}
							>
								{t('Install')} ({installable.length}) <ChevronDownIcon />
							</button>
							<PositionedDropdown
								isOpen={!!bulkAnchor && !bulkRunning}
								triggerElement={bulkAnchor}
								onClose={() => setBulkAnchor(null)}
							>
								{groups.map((group) => (
									<button
										key={group.id}
										type='button'
										className='ui-menu-item'
										onClick={() => void installSelected(group)}
									>
										{t(group.label)} ({group.targets.length}/
										{installable.length})
									</button>
								))}
							</PositionedDropdown>
							<button
								type='button'
								className='button danger smaller'
								onClick={stopSelected}
								disabled={bulkRunning || stoppable.length === 0}
							>
								{t('Stop')} ({stoppable.length})
							</button>
							<button
								type='button'
								className='button secondary smaller'
								disabled={bulkRunning}
								onClick={exitSelection}
							>
								{t('Cancel')}
							</button>
						</div>
					)}
				</div>
			</div>

			{registryError && (
				<p className='recipe-error' role='alert'>
					{t('Could not load registry')}: {t(registryError)}
				</p>
			)}
			{selectionMode && (bulkRunning || bulkResult) && (
				<p role='status'>
					{bulkRunning ? t('Installing recipes…') : bulkResult}
				</p>
			)}
			{visibleRecipes.length === 0 && (
				<p className='no-recipes'>
					{t('No recipes yet. Add one to install and run a local server.')}
				</p>
			)}

			{visibleRecipes.map((recipe) => {
				const status = statuses.get(recipe.id);
				const state = status?.state ?? 'not-installed';
				const definition = pluginTypeRegistry.get(recipe.type);
				const icon = recipe.icon ?? definition?.icon;
				const busy =
					state === 'installing' || !!status?.updating || pendingActions.has(recipe.id);
				const starting = state === 'starting';
				const stopping = state === 'stopping';
				const isService = recipe.type === 'service';
				const installed = !!installedMethods[recipe.id];
				const running = state === 'running' || !!status?.groupActive;
				const hasVariables = !!recipe.variables && recipe.variables.length > 0;
				const updateVersion = updatesAvailable.get(recipe.id);
				const locked = starting || stopping || busy;

				const docker = findMode(recipe, 'docker');
				const configurable = hasVariables || !!docker;
				const options = recipeInstallOptions(recipe);
				const picker = choosingMode === recipe.id;

				const beginInstall = (
					mode: InstallModeKind,
					source?: DockerInstallSource,
				) => {
					setChoosingMode(null);
					void perform(recipe.id, () => install(recipe.id, mode, source));
				};

				const installUpdate = (method?: InstallMethod) => {
					setChoosingMode(null);
					if (
						running &&
						!window.confirm(t('Update this recipe? It will be stopped and restarted.'))
					) return;
					void perform(recipe.id, () => update(recipe.id, updateVersion, method));
				};

				return (
					<div key={recipe.id} className='recipe-card'>
						<div className='recipe-card-main'>
							<div className='recipe-card-info'>
								{selectionMode && (
									<input
										type='checkbox'
										className='recipe-select'
										aria-label={t('Select {name}', { name: recipe.name })}
										checked={selected.has(recipe.id)}
										disabled={bulkRunning}
										onChange={() => toggleSelected(recipe.id)}
									/>
								)}
								{icon && (
									<span
										className='recipe-icon'
										aria-hidden='true'
										dangerouslySetInnerHTML={{ __html: icon }}
									/>
								)}
								<span className='recipe-name'>{recipe.name}</span>
								{recipe.version && (
									<span className='recipe-version-badge'>
										v{recipe.version}
									</span>
								)}
								{updateVersion && (
									<span className='recipe-update-badge'>
										{t('Update → v{version}', { version: updateVersion })}
									</span>
								)}
								<span className='recipe-type-badge'>
									{t(categoryOf(recipe))}
								</span>
								{status?.mode && !isService && (
									<span className='recipe-mode-badge'>
										{t(modeLabel(status.mode))}
									</span>
								)}
							</div>
							<div className='recipe-card-status'>
								<RendezvousAvatars recipe={recipe} active={running} />
								<span className={`recipe-state recipe-state-${state}`}>
									{t(status?.updating ? 'Updating…' : recipeStateLabels[state])}
								</span>
							</div>
						</div>

						{isService && (
							<div className='recipe-members'>
								{(members[recipe.id] ?? []).map((member) => {
									const count = Object.values(members).filter((group) =>
										group.some(
											(other) =>
												other.local === member.local &&
												(member.local
													? other.recipeId === member.recipeId
													: other.reference === member.reference),
										),
									).length;
									return (
										<div key={member.reference} className='recipe-card-main'>
											<div className='recipe-card-info'>
												<span>{member.name}</span>
												<small title={member.reference}>
													{member.local
														? t('Local')
														: member.reference.split('/')[0]}
												</small>
												{count > 1 && (
													<small>
														{t('Shared')} · {count}
													</small>
												)}
											</div>
											<small
												className={`recipe-state recipe-state-${member.state}`}
											>
												{!member.local && member.state === 'running'
													? t('Running (last checked)')
													: t(
															recipeStateLabels[
																member.state as RecipeRuntimeState
															] ?? member.state,
														)}
											</small>
										</div>
									);
								})}
								<small>
									{t(
										'Stopping or removing a service leaves its plugins running.',
									)}
								</small>
								{(members[recipe.id] ?? []).some((member) => !member.local) && (
									<button
										type='button'
										className='button'
										disabled={checking !== null || busy || locked}
										onClick={() => {
											setChecking(recipe.id);
											setCheckError('');
											void localCommand('recipes.service.check', {
												id: recipe.id,
											})
												.catch((error) => setCheckError(String(error)))
												.finally(() => setChecking(null));
										}}
									>
										{checking === recipe.id
											? t('Checking...')
											: t('Check members')}
									</button>
								)}
								{checkError && <small role='alert'>{t(checkError)}</small>}
							</div>
						)}
						{(actionErrors[recipe.id] || status?.lastError) && (
							<div className='recipe-error' role='alert'>
								{t(actionErrors[recipe.id] || status?.lastError || '')}
							</div>
						)}

						{picker && (
							<RecipeInstallPicker
								options={options}
								disabled={bulkRunning || locked}
								onChoose={(option) => beginInstall(option.mode, option.source)}
								onCancel={() => setChoosingMode(null)}
							/>
						)}

						<div className='recipe-actions'>
							{!running && !starting && !stopping && (
								<button
									type='button'
									className='button'
									disabled={bulkRunning || busy || options.length === 0}
									onClick={() =>
										options.length === 1
											? beginInstall(options[0].mode, options[0].source)
											: setChoosingMode(picker ? null : recipe.id)
									}
								>
									{installed ? t('Reinstall') : t('Install')}
								</button>
							)}
							{busy ? (
								<button
									type='button'
									className='button danger'
									onClick={() => void cancelInstall(recipe.id).catch((error) => setActionErrors((prev) => ({ ...prev, [recipe.id]: String(error) })))}
								>
									{t('Cancel')}
								</button>
							) : running || stopping ? (
								<button
									type='button'
									className='button danger'
									disabled={bulkRunning || stopping}
									onClick={() => stop(recipe.id)}
								>
									{stopping ? (
										<>
											<span className='loading-spinner inline' />
											{t('Stopping…')}
										</>
									) : (
										t('Stop')
									)}
								</button>
							) : (
								<button
									type='button'
									className='button primary'
									disabled={
										bulkRunning || busy || starting || stopping || !installed
									}
									onClick={() => run(recipe.id)}
								>
									{starting ? (
										<>
											<span className='loading-spinner inline' />
											{t('Starting…')}
										</>
									) : (
										t('Run')
									)}
								</button>
							)}

							<div className='recipe-actions-utility'>
								{updateVersion && !starting && !stopping && (
									<RecipeUpdateButton
										key={`${recipe.id}:${updateVersion}:${installedMethods[recipe.id] ?? ''}`}
										recipeId={recipe.id}
										version={updateVersion}
										installed={installed}
										disabled={bulkRunning || busy}
										onUpdate={installUpdate}
										onError={(error) =>
											setActionErrors((prev) => ({ ...prev, [recipe.id]: error }))
										}
									/>
								)}
								{configurable && (
									<IconButton
										icon={<SettingsIcon />}
										label={t('Settings')}
										tooltip={t('Configure this recipe.')}
										disabled={bulkRunning || locked}
										onClick={() => setConfiguring(recipe)}
									/>
								)}
								<IconButton
									icon={<EditIcon />}
									label={t('Edit')}
									tooltip={t('Open this recipe in the editor.')}
									disabled={bulkRunning || locked || (isService && running)}
									onClick={() => openEditor(recipe, 'guided')}
								/>
								<RecipeShareActions
									recipe={recipe}
									transportLocked={running || locked}
								/>
								{status && status.logTail.length > 0 && (
									<IconButton
										icon={<TerminalIcon />}
										label={
											expanded === recipe.id ? t('Hide log') : t('Show log')
										}
										onClick={() =>
											setExpanded(expanded === recipe.id ? null : recipe.id)
										}
									/>
								)}
								{installed && (
									<IconButton
										icon={<UninstallIcon />}
										label={t('Uninstall')}
										tooltip={t('Run the uninstall steps but keep the recipe.')}
										variant='danger'
										disabled={bulkRunning || busy || locked}
										onClick={() => uninstall(recipe.id)}
									/>
								)}
								<IconButton
									icon={<TrashIcon />}
									label={t('Remove')}
									tooltip={t('Delete this recipe from Chelys.')}
									variant='danger'
									disabled={bulkRunning || locked}
									onClick={() => remove(recipe.id)}
								/>
							</div>
						</div>

						{expanded === recipe.id && status && (
							<pre className='recipe-log'>{status.logTail.join('\n')}</pre>
						)}
					</div>
				);
			})}
		</div>
	);
};

export default RecipeList;
