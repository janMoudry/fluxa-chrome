import type { FluxaEventMap, FluxaEventMeta } from "@moudrey/fluxa-core";

export type ChromeDirection = "in" | "out" | "both";

export type ChromeMessageSender = {
	id?: string;
	url?: string;
	tab?: ChromeTab;
	frameId?: number;
};

export type ChromeMessageListener = (
	message: unknown,
	sender: ChromeMessageSender,
	sendResponse: (response?: unknown) => void,
) => boolean | void;

export type ChromeOnMessageEvent = {
	addListener(listener: ChromeMessageListener): void;
	removeListener(listener: ChromeMessageListener): void;
};

export type ChromeResponseCallback = (response?: unknown) => void;

export type ChromeRuntimeMessenger = {
	onMessage?: ChromeOnMessageEvent;
	sendMessage?: (
		message: unknown,
		responseCallback?: ChromeResponseCallback,
	) => void | Promise<unknown>;
	lastError?: { message?: string };
};

export type ChromeTab = {
	id?: number;
	active?: boolean;
	currentWindow?: boolean;
	windowId?: number;
	url?: string;
};

export type ChromeTabQuery = {
	active?: boolean;
	currentWindow?: boolean;
	windowId?: number;
	[key: string]: unknown;
};

export type ChromeTabsMessenger = {
	sendMessage?: (
		tabId: number,
		message: unknown,
		responseCallback?: ChromeResponseCallback,
	) => void | Promise<unknown>;
	query?: (
		queryInfo: ChromeTabQuery,
		callback: (tabs: ChromeTab[]) => void,
	) => void;
};

export type ChromeApi = {
	runtime?: ChromeRuntimeMessenger;
	tabs?: ChromeTabsMessenger;
};

export type ChromeTarget =
	| "runtime"
	| "activeTab"
	| { type: "runtime" }
	| { type: "tab"; tabId: number }
	| { type: "activeTab"; query?: ChromeTabQuery };

export type ChromeTargets = ChromeTarget | ChromeTarget[];

export type ChromeTargetResolver<
	Events extends FluxaEventMap = FluxaEventMap,
> = <K extends keyof Events>(
	event: K,
	data: Events[K],
	meta: FluxaEventMeta,
) => ChromeTargets | Promise<ChromeTargets>;

export type ChromeEnvelope = {
	type: "fluxa";
	v: 1;
	channel: string;
	event: string;
	data: unknown;
	meta: FluxaEventMeta;
	sourceContextId: string;
	messageId: string;
};

export type ChromePluginOptions<
	Events extends FluxaEventMap = FluxaEventMap,
> = {
	channel?: string;
	targets?: ChromeTargets | ChromeTargetResolver<Events>;
	direction?: ChromeDirection;
	filter?: <K extends keyof Events>(event: K, meta: FluxaEventMeta) => boolean;
	maxHops?: number;
	runtime?: ChromeRuntimeMessenger;
	tabs?: ChromeTabsMessenger;
	serialize?: (envelope: ChromeEnvelope) => unknown;
	deserialize?: (data: unknown) => ChromeEnvelope | null;
};
