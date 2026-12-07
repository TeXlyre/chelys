// src/components/plugin-host/RecipeInstallMenuItems.tsx
import { t } from '@/i18n';
import type { InstallOption } from '../../plugin-host/installOptions';
import { DownloadIcon, TerminalIcon } from '../common/Icons';

interface RecipeInstallMenuItemsProps {
	options: InstallOption[];
	preferred?: string | null;
	containerOnly?: boolean;
	onChoose: (option: InstallOption) => void;
}

export default function RecipeInstallMenuItems({
	options,
	preferred,
	containerOnly,
	onChoose,
}: RecipeInstallMenuItemsProps) {
	return options.map((option) => (
		<button
			type='button'
			className='ui-menu-item'
			data-density='compact'
			key={option.id}
			onClick={() => onChoose(option)}
		>
			{option.mode === 'docker' &&
				(option.source === 'registry' ? <DownloadIcon /> : <TerminalIcon />)}
			<span>
				{t(
					containerOnly
						? option.source === 'registry'
							? 'Pull container image'
							: 'Build image locally'
						: option.label,
				)}
			</span>
			{preferred === option.id && (
				<span className='ui-menu-meta'>{t('Previous installation method')}</span>
			)}
		</button>
	));
}
