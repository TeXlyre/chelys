// src/components/plugin-host/RecipeInstallPicker.tsx
import { useState } from 'react';

import { t } from '@/i18n';
import PositionedDropdown from '@texlyre/components/common/PositionedDropdown';
import type { InstallOption } from '../../plugin-host/installOptions';
import { modeLabel } from '../../plugin-host/types';
import { ChevronDownIcon } from '../common/Icons';
import RecipeInstallMenuItems from './RecipeInstallMenuItems';

interface RecipeInstallPickerProps {
	options: InstallOption[];
	disabled: boolean;
	onChoose: (option: InstallOption) => void;
	onCancel: () => void;
}

export default function RecipeInstallPicker({
	options,
	disabled,
	onChoose,
	onCancel,
}: RecipeInstallPickerProps) {
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	const container = options.filter((option) => option.mode === 'docker');
	const defaultContainer = container[0];
	const choose = (option: InstallOption) => {
		setAnchor(null);
		onChoose(option);
	};
	const containerLabel = (option: InstallOption) =>
		t(option.source === 'registry' ? 'Pull container image' : 'Build image locally');

	return (
		<div className='recipe-mode-picker'>
			<span className='recipe-mode-picker-label'>
				{t('Choose how to install:')}
			</span>
			{options.map((option) => {
				if (option.mode !== 'docker') {
					return (
						<button
							type='button'
							key={option.id}
							className='button'
							disabled={disabled}
							onClick={() => choose(option)}
						>
							{t(option.label)}
						</button>
					);
				}
				if (option !== container[0] || !defaultContainer) return null;
				if (container.length === 1) {
					return (
						<button
							type='button'
							key='docker'
							className='button'
							title={containerLabel(defaultContainer)}
							disabled={disabled}
							onClick={() => choose(defaultContainer)}
						>
							{t(modeLabel('docker'))}
						</button>
					);
				}
				return (
					<div key='docker' className='ui-control-cluster'>
						<div
							className='ui-button-group ui-split-button'
							data-variant='joined'
							data-size='control'
						>
							<button
								type='button'
								className='button ui-split-main'
								title={containerLabel(defaultContainer)}
								disabled={disabled}
								onClick={() => choose(defaultContainer)}
							>
								{t(modeLabel('docker'))}
							</button>
							<button
								type='button'
								className='button ui-split-toggle'
								aria-expanded={!!anchor && !disabled}
								aria-label={t('Container install options')}
								title={t('Container install options')}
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
							<RecipeInstallMenuItems
								options={container}
								containerOnly
								onChoose={choose}
							/>
						</PositionedDropdown>
					</div>
				);
			})}
			<button type='button' className='button' onClick={onCancel}>
				{t('Cancel')}
			</button>
		</div>
	);
}
