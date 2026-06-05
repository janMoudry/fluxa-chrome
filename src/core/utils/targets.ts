import type { ChromeTarget, ChromeTargets } from "../types";

export function toTargetList(targets: ChromeTargets): ChromeTarget[] {
	return Array.isArray(targets) ? targets : [targets];
}
