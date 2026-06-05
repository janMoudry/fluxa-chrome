import type { ChromeApi } from "../types";

type GlobalChrome = {
	chrome?: ChromeApi;
};

export function getGlobalChrome(): ChromeApi {
	return (globalThis as GlobalChrome).chrome ?? {};
}

export function getChromeApi(overrides: ChromeApi): ChromeApi {
	const globalChrome = getGlobalChrome();
	return {
		runtime: overrides.runtime ?? globalChrome.runtime,
		tabs: overrides.tabs ?? globalChrome.tabs,
	};
}
