// chelys.config.ts
export interface ChelysConfig {
	productName: string;
	themeToggle: { light: string; dark: string };
	userdata: {
		version: string;
		default: {
			settings: Record<string, unknown>;
		};
	};
}

const config: ChelysConfig = {
	productName: 'Chelys',
	themeToggle: { light: 'light', dark: 'dark' },
	userdata: {
		version: '0.1.0',
		default: {
			settings: {
				themeVariant: 'light',
				recipeRegistryUrl:
					'https://texlyre.github.io/chelys-recipes/api/recipes.json',
				recipeUpdateCheckMinutes: 30,
				enableCodedSeeds: false,
				collabSignalingServers: 'wss://ywebrtc.texlyre.org',
				headlessSignalingOrigin: 'http://localhost:5173',
				collabAutoReconnect: true,
				closeBehavior: 'tray',
				recipePlatformOverride: 'auto',
				dynamicPortFallback: true,
				defaultContainerEngine: 'docker',
				podmanUnqualifiedSearchRegistries: 'docker.io',
				serviceHost: 'localhost',
				texlyreBaseUrl: 'https://texlyre.org/texlyre',
				traefikEnabled: false,
				traefikBaseUrl: 'ws://localhost:8000',
				traefikBackendHost: 'auto',
				traefikRouteServerPort: 8099,
			},
		},
	},
};

export default config;
