import type {
	FluxaEmitFn,
	FluxaEventMap,
	FluxaPlugin,
} from "@moudrey/fluxa-core";

import {
	DEFAULT_CHANNEL,
	DEFAULT_MAX_HOPS,
	PROTOCOL_VERSION,
} from "./constants";
import type {
	ChromeApi,
	ChromeEnvelope,
	ChromeMessageListener,
	ChromePluginOptions,
	ChromeRuntimeMessenger,
	ChromeTarget,
	ChromeTargets,
} from "./types";
import { getChromeApi } from "./utils/browser";
import { defaultDeserialize, normalizeMeta } from "./utils/envelope";
import { createMessageId } from "./utils/id";
import { createSeenTracker } from "./utils/seen";
import { toTargetList } from "./utils/targets";

export function chromePlugin<Events extends FluxaEventMap = FluxaEventMap>(
	options: ChromePluginOptions<Events> = {},
): FluxaPlugin<Events> {
	const channel = options.channel ?? DEFAULT_CHANNEL;
	const direction = options.direction ?? "both";
	const targets = options.targets ?? "runtime";
	const maxHops = options.maxHops ?? DEFAULT_MAX_HOPS;
	const serialize = options.serialize ?? ((envelope: ChromeEnvelope) => envelope);
	const deserialize = options.deserialize ?? defaultDeserialize;
	const filter = options.filter;
	const chromeApi = getChromeApi({
		runtime: options.runtime,
		tabs: options.tabs,
	});

	const { hasSeen, markSeen } = createSeenTracker();
	let contextId = "";
	let emitLocal: FluxaEmitFn<Events> | null = null;
	let listener: ChromeMessageListener | null = null;

	return {
		setup(ctx) {
			contextId = ctx.contextId;
			emitLocal = ctx.emitLocal;

			if (direction === "out") return;
			if (!chromeApi.runtime?.onMessage) return;

			listener = (message) => {
				if (!emitLocal) return;

				const envelope = deserialize(message);
				if (!envelope) return;
				if (envelope.channel !== channel) return;
				if (envelope.sourceContextId === contextId) return;

				if (hasSeen(envelope.messageId)) return;
				markSeen(envelope.messageId);

				const baseMeta = normalizeMeta(envelope.meta);
				const path = baseMeta.path ? [...baseMeta.path] : [];
				if (path.includes(contextId)) return;
				if (maxHops !== undefined && path.length >= maxHops) return;
				path.push(contextId);

				const nextMeta = { ...baseMeta, path };
				const eventKey = envelope.event as keyof Events;

				if (filter && !filter(eventKey, nextMeta)) return;

				emitLocal(eventKey, envelope.data as Events[keyof Events], nextMeta);
			};

			chromeApi.runtime.onMessage.addListener(listener);
		},
		onEmit(event, data, meta) {
			if (direction === "in") return;
			if (filter && !filter(event, meta)) return;

			const path = Array.isArray(meta.path) ? meta.path : [];
			if (maxHops !== undefined && path.length >= maxHops) return;

			const envelope: ChromeEnvelope = {
				type: "fluxa",
				v: PROTOCOL_VERSION,
				channel,
				event: String(event),
				data,
				meta,
				sourceContextId: contextId,
				messageId: createMessageId(),
			};

			const payload = serialize(envelope);
			const resolvedTargets =
				typeof targets === "function"
					? targets(event, data, meta)
					: targets;

			if (isPromiseLike(resolvedTargets)) {
				void resolvedTargets.then((nextTargets) => {
					sendToTargets(chromeApi, payload, nextTargets);
				});
				return;
			}

			sendToTargets(chromeApi, payload, resolvedTargets);
		},
		onDestroy() {
			if (listener && chromeApi.runtime?.onMessage) {
				chromeApi.runtime.onMessage.removeListener(listener);
			}
			listener = null;
		},
	};
}

function sendToTargets(
	chromeApi: ChromeApi,
	payload: unknown,
	targets: ChromeTargets,
) {
	for (const target of toTargetList(targets)) {
		sendToTarget(chromeApi, payload, target);
	}
}

function sendToTarget(
	chromeApi: ChromeApi,
	payload: unknown,
	target: ChromeTarget,
) {
	if (
		target === "runtime" ||
		(typeof target === "object" && target.type === "runtime")
	) {
		sendRuntimeMessage(chromeApi.runtime, payload);
		return;
	}

	if (
		target === "activeTab" ||
		(typeof target === "object" && target.type === "activeTab")
	) {
		const query =
			target === "activeTab"
				? { active: true, currentWindow: true }
				: (target.query ?? { active: true, currentWindow: true });

		chromeApi.tabs?.query?.(query, (tabs) => {
			const tabId = tabs.find((tab) => typeof tab.id === "number")?.id;
			if (typeof tabId === "number") {
				sendTabMessage(chromeApi, tabId, payload);
			}
		});
		return;
	}

	if (typeof target === "object" && target.type === "tab") {
		sendTabMessage(chromeApi, target.tabId, payload);
	}
}

function sendRuntimeMessage(
	runtime: ChromeRuntimeMessenger | undefined,
	payload: unknown,
) {
	try {
		runtime?.sendMessage?.(payload, () => {
			void runtime.lastError?.message;
		});
	} catch {
		// Ignore unreachable extension contexts.
	}
}

function sendTabMessage(chromeApi: ChromeApi, tabId: number, payload: unknown) {
	try {
		chromeApi.tabs?.sendMessage?.(tabId, payload, () => {
			void chromeApi.runtime?.lastError?.message;
		});
	} catch {
		// Ignore tabs without a receiver.
	}
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
	return (
		typeof value === "object" &&
		value !== null &&
		"then" in value &&
		typeof (value as Promise<T>).then === "function"
	);
}
