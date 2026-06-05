import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { chromePlugin } from "../src";
import type {
	ChromeMessageListener,
	ChromeRuntimeMessenger,
	ChromeTabsMessenger,
} from "../src";

type Events = {
	"test:event": { value: number };
	"call:start": { prospectId: string };
};

const baseMeta = {
	id: "meta-1",
	timestamp: 1,
	path: [] as string[],
};

function createRuntimeMock() {
	let listener: ChromeMessageListener | null = null;
	const sendMessage = vi.fn();
	const addListener = vi.fn((nextListener: ChromeMessageListener) => {
		listener = nextListener;
	});
	const removeListener = vi.fn((nextListener: ChromeMessageListener) => {
		if (listener === nextListener) listener = null;
	});

	const runtime: ChromeRuntimeMessenger = {
		onMessage: {
			addListener,
			removeListener,
		},
		sendMessage,
	};

	return {
		runtime,
		sendMessage,
		addListener,
		removeListener,
		dispatch(message: unknown) {
			listener?.(message, {}, vi.fn());
		},
	};
}

function createTabsMock() {
	const sendMessage = vi.fn();
	const query = vi.fn((_queryInfo, callback: (tabs: Array<{ id: number }>) => void) => {
		callback([{ id: 9 }]);
	});

	const tabs: ChromeTabsMessenger = {
		sendMessage,
		query,
	};

	return { tabs, sendMessage, query };
}

describe("chromePlugin", () => {
	let emitLocal: ReturnType<typeof vi.fn>;
	let cleanup: Array<() => void>;

	beforeEach(() => {
		emitLocal = vi.fn();
		cleanup = [];
	});

	afterEach(() => {
		for (const run of cleanup) run();
		cleanup = [];
		emitLocal.mockClear();
	});

	it("sends outbound messages through runtime by default", () => {
		const { runtime, sendMessage } = createRuntimeMock();
		const plugin = chromePlugin<Events>({ channel: "chan", runtime });

		plugin.setup?.({ contextId: "ctx", emitLocal });
		cleanup.push(() => plugin.onDestroy?.());

		plugin.onEmit?.("test:event", { value: 42 }, baseMeta, emitLocal);

		expect(sendMessage).toHaveBeenCalledTimes(1);
		const [payload] = sendMessage.mock.calls[0];
		expect(payload).toMatchObject({
			type: "fluxa",
			v: 1,
			channel: "chan",
			event: "test:event",
			data: { value: 42 },
			meta: baseMeta,
			sourceContextId: "ctx",
		});
	});

	it("accepts inbound messages from runtime", () => {
		const { runtime, dispatch } = createRuntimeMock();
		const plugin = chromePlugin<Events>({ channel: "chan", runtime });

		plugin.setup?.({ contextId: "ctx", emitLocal });
		cleanup.push(() => plugin.onDestroy?.());

		dispatch({
			type: "fluxa",
			v: 1,
			channel: "chan",
			event: "test:event",
			data: { value: 1 },
			meta: { id: "m1", timestamp: 1, path: [] },
			sourceContextId: "remote",
			messageId: "msg-1",
		});

		expect(emitLocal).toHaveBeenCalledTimes(1);
		expect(emitLocal).toHaveBeenCalledWith(
			"test:event",
			{ value: 1 },
			expect.objectContaining({ path: ["ctx"] }),
		);
	});

	it("deduplicates inbound messages and ignores messages from itself", () => {
		const { runtime, dispatch } = createRuntimeMock();
		const plugin = chromePlugin<Events>({ channel: "chan", runtime });

		plugin.setup?.({ contextId: "ctx", emitLocal });
		cleanup.push(() => plugin.onDestroy?.());

		const envelope = {
			type: "fluxa",
			v: 1,
			channel: "chan",
			event: "test:event",
			data: { value: 2 },
			meta: { id: "m2", timestamp: 2, path: [] },
			sourceContextId: "remote",
			messageId: "msg-dup",
		};

		dispatch(envelope);
		dispatch(envelope);
		dispatch({ ...envelope, sourceContextId: "ctx", messageId: "msg-self" });

		expect(emitLocal).toHaveBeenCalledTimes(1);
	});

	it("sends outbound messages to tab targets", () => {
		const { runtime } = createRuntimeMock();
		const { tabs, sendMessage, query } = createTabsMock();
		const plugin = chromePlugin<Events>({
			channel: "chan",
			runtime,
			tabs,
			targets: [{ type: "tab", tabId: 3 }, "activeTab"],
		});

		plugin.setup?.({ contextId: "ctx", emitLocal });
		cleanup.push(() => plugin.onDestroy?.());

		plugin.onEmit?.("test:event", { value: 3 }, baseMeta, emitLocal);

		expect(query).toHaveBeenCalledWith(
			{ active: true, currentWindow: true },
			expect.any(Function),
		);
		expect(sendMessage).toHaveBeenCalledTimes(2);
		expect(sendMessage.mock.calls[0][0]).toBe(3);
		expect(sendMessage.mock.calls[1][0]).toBe(9);
	});

	it("respects filter and maxHops", () => {
		const { runtime, sendMessage, dispatch } = createRuntimeMock();
		const filter = vi.fn(() => false);
		const plugin = chromePlugin<Events>({
			channel: "chan",
			runtime,
			filter,
			maxHops: 1,
		});

		plugin.setup?.({ contextId: "ctx", emitLocal });
		cleanup.push(() => plugin.onDestroy?.());

		plugin.onEmit?.("test:event", { value: 4 }, baseMeta, emitLocal);
		dispatch({
			type: "fluxa",
			v: 1,
			channel: "chan",
			event: "test:event",
			data: { value: 4 },
			meta: { id: "m4", timestamp: 4, path: ["a"] },
			sourceContextId: "remote",
			messageId: "msg-filter",
		});

		expect(sendMessage).toHaveBeenCalledTimes(0);
		expect(emitLocal).toHaveBeenCalledTimes(0);
		expect(filter).toHaveBeenCalledTimes(1);
	});
});
