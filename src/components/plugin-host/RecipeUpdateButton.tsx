// src/components/plugin-host/RecipeUpdateButton.tsx
import { useEffect, useState } from 'react';

import { t } from '@/i18n';
import IconButton from '@texlyre/components/common/IconButton';
import PositionedDropdown from '@texlyre/components/common/PositionedDropdown';
import { localCommand } from '../../control/localClient';
import type { InstallMethod, RecipeUpdateOptions } from '../../plugin-host/installOptions';
import { ChevronDownIcon, RecipeUpdateIcon } from '../common/Icons';
import RecipeInstallMenuItems from './RecipeInstallMenuItems';

interface RecipeUpdateButtonProps {
	recipeId: string;
	version: string;
	installed: boolean;
	disabled: boolean;
	onUpdate: (method?: InstallMethod) => void;
	onError: (error: string) => void;
}

/** The primary icon keeps the installed method; the chevron opens the method menu. */
export default function RecipeUpdateButton({
	recipeId,
	version,
	installed,
	disabled,
	onUpdate,
	onError,
}: RecipeUpdateButtonProps) {
	const [preview, setPreview] = useState<RecipeUpdateOptions | null>(null);
	const [error, setError] = useState('');
	const [retry, setRetry] = useState(0);
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	useEffect(() => {
		if (!installed) return;
		let active = true;
		void localCommand<RecipeUpdateOptions>('recipes.update.options', {
			id: recipeId,
			version,
		})
			.then((result) => {
				if (active) setPreview(result);
			})
			.catch((reason: unknown) => {
				if (active) {
					setError(reason instanceof Error ? reason.message : String(reason));
				}
			});
		return () => {
			active = false;
		};
	}, [recipeId, version, installed, retry]);

	const needsChoice = installed && preview !== null && !preview.preferred;
	const loading = installed && !preview && !error;
	const tooltip = error
		? `${t(error)} · ${t('Retry')}`
		: needsChoice
			? t(
					preview.options.length
						? 'The previous installation method is unavailable. Choose another method.'
						: 'No compatible installation method is available in this version.',
				)
			: t('Update to v{version}', { version });

	const showMenu = !!preview &&
		(preview.options.length > 1 || (needsChoice && preview.options.length > 0));
	const updateLabel = t('Update to v{version}', { version });
	const updateIcon = loading ? (
		<span className='loading-spinner inline' />
	) : (
		<RecipeUpdateIcon />
	);
	const activate = () => {
		setAnchor(null);
		if (error) {
			onError(error);
			setError('');
			setRetry((value) => value + 1);
		} else if (needsChoice) {
			onError('No compatible installation method is available in this version.');
		} else onUpdate();
	};

	if (!showMenu || !preview) {
		return (
			<IconButton
				icon={updateIcon}
				label={t('Update')}
				tooltip={tooltip}
				variant='warn'
				disabled={disabled || loading}
				onClick={activate}
			/>
		);
	}

	return (
		<div className='ui-control-cluster'>
			<div
				className='ui-button-group ui-split-button'
				data-variant='joined'
				data-size='control'
			>
				<button
					type='button'
					className='button warn icon-only ui-split-main'
					aria-label={updateLabel}
					title={tooltip}
					disabled={disabled}
					onClick={(event) => {
						if (needsChoice) setAnchor(event.currentTarget.parentElement);
						else activate();
					}}
				>
					{updateIcon}
				</button>
				<button
					type='button'
					className='button warn ui-split-toggle'
					aria-label={t('Choose how to update:')}
					aria-expanded={!!anchor && !disabled}
					title={t('Choose how to update:')}
					disabled={disabled}
					onClick={(event) =>
						setAnchor(anchor ? null : event.currentTarget.parentElement)
					}
				>
					<ChevronDownIcon />
				</button>
			</div>
			<PositionedDropdown
				isOpen={!!anchor && !disabled}
				triggerElement={anchor}
				onClose={() => setAnchor(null)}
			>
				<div className='ui-menu-title'>{updateLabel}</div>
				{needsChoice && (
					<div className='ui-menu-title' data-tone='secondary'>
						{tooltip}
					</div>
				)}
				<RecipeInstallMenuItems
					options={preview.options}
					preferred={preview.preferred}
					onChoose={(option) => {
						setAnchor(null);
						onUpdate({ mode: option.mode, source: option.source });
					}}
				/>
			</PositionedDropdown>
		</div>
	);
}
