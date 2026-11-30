import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, readFile, stat } from "node:fs/promises";
import { basename, delimiter, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { credentialRef } from "@deepseek-ai/dsh-credentials";
import { dshHomePath } from "@deepseek-ai/dsh-home-paths";
import z from "@deepseek-ai/schemastery";
import { Buffer as Buffer$1 } from "node:buffer";
//#region lib/types/protocol.js
/** Endpoint for engine readiness and local voice choices. */
const setupPath = "/api/digital-human/setup";
/** Endpoint for the configured example's reference image. */
const exampleReferencePath = "/api/digital-human/example-reference";
/** Endpoint for creating a local cloned voice from a reference recording. */
const voicePath = "/api/digital-human/voices";
/** Endpoint for listing saved clones independently of video readiness. */
const cloneVoicesPath = "/api/digital-human/clone-voices";
/** Endpoint for renaming or deleting a saved clone. */
const editVoicePath = "/api/digital-human/edit-voice";
/**
* Check whether a value identifies a saved clone.
* @param value - Identifier read from an HTTP request or voice listing.
* @returns Whether the value is safe to use in the clone path.
*/
function isCloneVoiceId(value) {
	return typeof value === "string" && /^[a-f0-9]{12}$/.test(value);
}
/**
* Check an opaque Fish Audio voice identifier before passing it in a URL.
* @param value - Untrusted identifier.
* @returns Whether it is a safe identifier.
*/
function isFishVoiceId(value) {
	return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
/** Filename extensions accepted by the Qwen voice store. */
const voiceAudioExtensions = [
	"wav",
	"mp3",
	"m4a",
	"flac",
	"webm",
	"ogg",
	"mp4",
	"caf"
];
/**
* Check the recording format declared by its filename.
* @param name - Uploaded filename without a directory.
* @returns Whether the Qwen voice store accepts the declared format.
*/
function isVoiceAudioName(name) {
	return !/[\/\\]/u.test(name) && voiceAudioExtensions.some((extension) => name.toLowerCase().endsWith("." + extension));
}
/** Endpoint for submitting a render. */
const jobsPath = "/api/digital-human/jobs";
/** Endpoint for looking up a render by its opaque identifier. */
const statusPath = "/api/digital-human/status";
/** Endpoint that streams the completed MP4 to the authenticated browser. */
const videoPath = "/api/digital-human/video";
/** Create a Fish Audio preview. */
const fishPreviewPath = "/api/digital-human/fish-preview";
/** Stream a completed Fish Audio preview by ID. */
const fishAudioPath = "/api/digital-human/fish-audio";
/** List and save named Fish Audio presets on this installation. */
const fishPresetsPath = "/api/digital-human/fish-presets";
/** Reference shared by the DSH Settings section and the preview route. */
const fishCredentialRef = "FISH_AUDIO_API_KEY";
/** Largest script accepted by the workbench, in UTF-16 code units. */
const maxScriptLength = 4e3;
/**
* Check that a preview identifier can be used in the private renderer URL.
* @param value - Untrusted request or response value.
* @returns Whether it has the renderer-issued ID format.
*/
function isFishPreviewId(value) {
	return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}
/** Fish Audio failures safe to forward from the renderer. */
const fishFailureCodes = [
	"fishNotConfigured",
	"fishAuth",
	"fishCredit",
	"fishBusy",
	"fishUnavailable",
	"fishVoice",
	"fishInvalidSettings",
	"fishPreviewMissing",
	"fishPreviewStale",
	"fishPreviewTooLong",
	"fishPresetSaveUnknown",
	"fishPresetsUnavailable",
	"fishClonePermission",
	"fishVoiceLibraryFailed"
];
/**
* Validate an identifier before using it in a job URL.
* @param value - engine response, URL parameter, or restored browser value.
* @returns Whether the value is a renderer job identifier.
*/
function isJobId(value) {
	return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}
//#endregion
//#region lib/types/routes.js
/** Translate the local LTX renderer's API into the owner-only workbench protocol. */
var RouteFailure = class extends Error {
	code;
	status;
	constructor(code, status) {
		super(code);
		this.code = code;
		this.status = status;
	}
};
function reply(body, status = 200) {
	return Response.json(body, {
		status,
		headers: { "cache-control": "no-store" }
	});
}
function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
}
function fishVoiceOf(value) {
	const { id, label, state } = record(value);
	if (!isFishVoiceId(id) || typeof label !== "string" || state !== "trained" && state !== "processing" && state !== "failed") throw new RouteFailure("invalidResponse", 502);
	return {
		id,
		label,
		state,
		kind: "fishClone"
	};
}
async function readBody(source, limit, overflow, invalid, signal) {
	const reader = source.body?.getReader();
	if (!reader) throw invalid;
	const chunks = [];
	let bytes = 0;
	const cancel = () => {
		reader.cancel().catch((_error) => {});
	};
	signal.addEventListener("abort", cancel, { once: true });
	try {
		for (;;) {
			signal.throwIfAborted();
			const { value, done } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > limit) {
				if (source instanceof Response) cancel();
				throw overflow;
			}
			chunks.push(value);
		}
		return Buffer$1.concat(chunks, bytes);
	} finally {
		signal.removeEventListener("abort", cancel);
		reader.releaseLock();
	}
}
async function readJson(source, limit, overflow, invalid, signal) {
	const bytes = await readBody(source, limit, overflow, invalid, signal);
	try {
		return JSON.parse(bytes.toString("utf8"));
	} catch (_error) {
		throw invalid;
	}
}
async function voiceUpload(request, signal) {
	const invalidFields = new RouteFailure("invalidVoiceFields", 400);
	const oversized = new RouteFailure("voiceAudioTooLarge", 413);
	const contentType = request.headers.get("content-type");
	if (!contentType || contentType.split(";")[0]?.trim().toLowerCase() !== "multipart/form-data") throw invalidFields;
	const maxBodyBytes = 21004288;
	if (Number(request.headers.get("content-length")) > maxBodyBytes) throw oversized;
	const bytes = await readBody(request, maxBodyBytes, oversized, invalidFields, signal);
	let form;
	try {
		form = await new Response(bytes, { headers: { "content-type": contentType } }).formData();
	} catch (_error) {
		throw invalidFields;
	}
	const name = form.get("name");
	const transcript = form.get("reference_text");
	if (typeof name !== "string" || !name.trim() || name.trim().length > 80 || typeof transcript !== "string" || !transcript.trim() || transcript.trim().length > 4e3) throw invalidFields;
	const audio = form.get("audio");
	if (!(audio instanceof File) || !audio.size || !isVoiceAudioName(audio.name)) throw new RouteFailure("invalidVoiceAudio", 400);
	if (audio.size > 20971520) throw oversized;
	const upload = new FormData();
	upload.set("name", name.trim());
	upload.set("reference_text", transcript.trim());
	upload.set("audio", audio);
	return upload;
}
function decodeMedia(media, maxUploadBytes) {
	if (typeof media !== "string" || media.length === 0 || media.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(media)) throw new RouteFailure("invalidMedia", 400);
	const bytes = Buffer$1.from(media, "base64");
	if (bytes.length > maxUploadBytes) throw new RouteFailure("uploadTooLarge", 413);
	const png = bytes.subarray(0, 8).equals(Buffer$1.from([
		137,
		80,
		78,
		71,
		13,
		10,
		26,
		10
	]));
	const jpeg = bytes.subarray(0, 3).equals(Buffer$1.from([
		255,
		216,
		255
	]));
	const video = [
		"ftyp",
		"moov",
		"mdat",
		"wide",
		"free"
	].includes(bytes.toString("ascii", 4, 8));
	if (!png && !jpeg && !video) throw new RouteFailure("invalidMedia", 400);
	return media;
}
function voicesOf(value) {
	const data = record(value);
	return ["builtin", "clone"].flatMap((kind) => {
		const rows = data[kind === "builtin" ? "builtin" : "clones"];
		if (!Array.isArray(rows)) return [];
		return rows.flatMap((row) => {
			const { id, label, name, reference_text: reference } = record(row);
			if (typeof id !== "string" || !id) return [];
			if (kind === "clone" && typeof reference !== "string") return [];
			const display = kind === "clone" ? name : label;
			return [{
				id,
				label: typeof display === "string" && display ? display : id,
				kind,
				...typeof reference === "string" && { reference }
			}];
		});
	});
}
const runningStages = new Set([
	"queued",
	"avatar",
	"voice",
	"lipsync",
	"mux"
]);
const fishRendererFailures = [
	...fishFailureCodes,
	"invalidVoiceAudio",
	"voiceAudioTooLarge",
	"invalidVoiceName",
	"voiceSaveUnknown",
	"voiceChangeUnknown",
	"voiceMissing"
];
function jobOf(value) {
	const { status, stage, progress, result } = record(value);
	if (status === "complete") {
		const { output_name: filename } = record(result);
		return {
			status,
			stage: "complete",
			progress: 100,
			filename: typeof filename === "string" && /^[^/\\\x00-\x1f]{1,180}\.mp4$/iu.test(filename) ? filename : "digital-human.mp4"
		};
	}
	if (typeof progress !== "number" || !Number.isFinite(progress)) throw new RouteFailure("invalidResponse", 502);
	const percent = Math.max(0, Math.min(99, progress));
	if (status === "failed") return {
		status,
		stage: status,
		progress: percent
	};
	if (status === "queued" || status === "running") return {
		status,
		stage: runningStages.has(stage) ? stage : "queued",
		progress: percent
	};
	throw new RouteFailure("invalidResponse", 502);
}
/**
* Create bounded workbench routes for a single loopback renderer.
* @param endpoint - validated origin of the existing LTX service.
* @param voiceEndpoint - authenticated private base URL of the Qwen voice store.
* @param limits - request deadline and byte limits.
* @param lifetime - aborts outstanding HTTP work when this activation unloads.
* @param token - private renderer credential.
* @param transport - HTTP transport for the renderer.
* @param resolveFishKey - reads the effective Fish Audio credential for the current operation.
* @param example - optional starter inputs and their validated reference image.
* @returns Readiness, voice library, submission, status and streaming handlers.
*/
function createRoutes(endpoint, voiceEndpoint, limits, lifetime, token, transport, resolveFishKey, example) {
	const invalidInput = new RouteFailure("invalidInput", 400);
	const uploadTooLarge = new RouteFailure("uploadTooLarge", 413);
	const invalidResponse = new RouteFailure("invalidResponse", 502);
	const missingJob = new RouteFailure("missingJob", 404);
	const notReady = new RouteFailure("notReady", 503);
	function fishFailure(response) {
		const header = response.headers.get("x-avatar-fish-error");
		const code = fishRendererFailures.find((value) => value === header);
		return code && !response.ok ? new RouteFailure(code, response.status) : void 0;
	}
	async function upstream(path, signal, body, fishKey) {
		const form = body instanceof FormData;
		const response = await transport(new URL(path, endpoint), {
			signal,
			redirect: "error",
			headers: {
				"x-avatar-token": token,
				...body && !form && { "content-type": "application/json" },
				...fishKey !== void 0 && { "x-avatar-fish-key": fishKey }
			},
			...body && {
				method: "POST",
				body: form ? body : JSON.stringify(body)
			}
		});
		try {
			const providerFailure = fishFailure(response);
			if (providerFailure) throw providerFailure;
			if (response.status === 422 && path.startsWith("/fish/")) throw new RouteFailure("fishInvalidSettings", 400);
			if (response.status === 404 && path.startsWith("/jobs/")) throw missingJob;
			if (response.status === 404 && path === "/jobs" && body) throw new RouteFailure("invalidVoice", 400);
			if (response.status === 503 && body) throw notReady;
			if (response.status === 409 && body) throw new RouteFailure("engineBusy", 409);
			if (!response.ok) throw new RouteFailure("unavailable", 502);
			return await readJson(response, 1024 * 1024, invalidResponse, invalidResponse, signal);
		} finally {
			if (!response.bodyUsed) await response.body?.cancel();
		}
	}
	function route(run, timeoutMs = limits.requestTimeoutMs) {
		return async (request) => {
			const signal = AbortSignal.any([
				request.signal,
				lifetime,
				AbortSignal.timeout(timeoutMs)
			]);
			try {
				signal.throwIfAborted();
				return await run(request, signal);
			} catch (error) {
				if (error instanceof RouteFailure) return reply({ error: error.code }, error.status);
				return reply({ error: "unavailable" }, 503);
			}
		};
	}
	function jobId(request) {
		const id = new URL(request.url).searchParams.get("id");
		if (!isJobId(id)) throw invalidInput;
		return id;
	}
	async function fishInput(request, signal, limit) {
		if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") throw invalidInput;
		return record(await readJson(request, limit, invalidInput, invalidInput, signal));
	}
	async function fishKey() {
		const key = await resolveFishKey();
		if (!key) throw new RouteFailure("fishNotConfigured", 409);
		if (!/^[!-~]{1,4096}$/.test(key)) throw new RouteFailure("fishAuth", 400);
		return key;
	}
	function usesFish(request) {
		const provider = new URL(request.url).searchParams.get("provider");
		if (provider !== null && provider !== "fish" && provider !== "qwen") throw invalidInput;
		return provider === "fish";
	}
	return {
		setup: route(async (_request, signal) => {
			const health = record(await upstream("/health", signal));
			const direct = health.ltx_direct === true;
			const voices = direct ? voicesOf(await upstream("/voices", signal)) : [];
			return reply({
				direct,
				expressive: direct && health.ltx_expressive === true,
				maxUploadBytes: limits.maxUploadBytes,
				fish: Boolean(await resolveFishKey()),
				voices: voices.map(({ id, label, kind }) => ({
					id,
					label,
					kind
				})),
				...example && { example: example.details }
			});
		}),
		exampleReference: route(async () => example ? new Response(example.reference, { headers: {
			"cache-control": "no-store",
			"x-content-type-options": "nosniff"
		} }) : reply({ error: "unavailable" }, 404)),
		listClones: route(async (request, signal) => {
			if (usesFish(request)) {
				const result = await upstream("/fish/voices", signal, void 0, await fishKey());
				if (!Array.isArray(result)) throw invalidResponse;
				return reply(result.map(fishVoiceOf));
			}
			const response = await transport(new URL("api/voices", voiceEndpoint), {
				signal,
				redirect: "error"
			});
			try {
				if (!response.ok) throw new RouteFailure("unavailable", 502);
				return reply(voicesOf(await readJson(response, 1024 * 1024, invalidResponse, invalidResponse, signal)).flatMap(({ id, label, kind }) => kind === "clone" && isCloneVoiceId(id) ? [{
					id,
					label,
					kind
				}] : []));
			} finally {
				if (!response.bodyUsed) await response.body?.cancel();
			}
		}),
		editVoice: route(async (request, signal) => {
			if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") throw invalidInput;
			const { kind, id, label } = record(await readJson(request, 1024, invalidInput, invalidInput, signal));
			if (typeof id !== "string" || kind !== "rename" && kind !== "delete") throw invalidInput;
			const name = typeof label === "string" ? label.trim() : "";
			if (kind === "rename" && (!name || name.length > 80)) throw new RouteFailure("invalidVoiceName", 400);
			if (usesFish(request)) {
				if (!isFishVoiceId(id)) throw invalidInput;
				await upstream("/fish/edit-voice", signal, {
					id,
					kind,
					name
				}, await fishKey());
				return new Response(null, {
					status: 204,
					headers: { "cache-control": "no-store" }
				});
			}
			if (!isCloneVoiceId(id)) throw invalidInput;
			const unknown = new RouteFailure("voiceChangeUnknown", 502);
			try {
				const response = kind === "delete" ? await transport(new URL("voices/" + id, endpoint), {
					method: "DELETE",
					signal,
					headers: { "x-avatar-token": token },
					redirect: "error"
				}) : await transport(new URL("api/voices/" + id, voiceEndpoint), {
					method: "PATCH",
					signal,
					headers: { "content-type": "application/json" },
					redirect: "error",
					body: JSON.stringify({ name })
				});
				await response.body?.cancel();
				if (response.status === 404) throw new RouteFailure("voiceMissing", 404);
				if (response.status === 409 && kind === "delete") throw new RouteFailure("voiceInUse", 409);
				if (response.status !== 204) throw unknown;
				return new Response(null, {
					status: 204,
					headers: { "cache-control": "no-store" }
				});
			} catch (error) {
				if (error instanceof RouteFailure) throw error;
				throw unknown;
			}
		}),
		createVoice: route(async (request, signal) => {
			const body = await voiceUpload(request, signal);
			signal.throwIfAborted();
			if (usesFish(request)) {
				const key = await fishKey();
				try {
					return reply(fishVoiceOf(await upstream("/fish/voices", signal, body, key)), 201);
				} catch (error) {
					if (error instanceof RouteFailure && error.code !== "unavailable" && error.code !== "invalidResponse") throw error;
					throw new RouteFailure("voiceSaveUnknown", 502);
				}
			}
			const unknown = new RouteFailure("voiceSaveUnknown", 502);
			try {
				const response = await transport(new URL("api/voices", voiceEndpoint), {
					method: "POST",
					signal,
					body,
					redirect: "error"
				});
				try {
					if (response.status === 400 || response.status === 422) throw new RouteFailure("invalidVoiceAudio", 400);
					if (response.status !== 201) throw unknown;
					const { id, name: label, kind } = record(await readJson(response, 64 * 1024, unknown, unknown, signal));
					if (!isCloneVoiceId(id) || typeof label !== "string" || kind !== "clone") throw unknown;
					return reply({
						id,
						label,
						kind
					}, 201);
				} finally {
					if (!response.bodyUsed) await response.body?.cancel();
				}
			} catch (error) {
				if (error instanceof RouteFailure) throw error;
				throw unknown;
			}
		}, limits.fishPreviewTimeoutMs),
		previewFish: route(async (request, signal) => {
			const result = record(await upstream("/fish/preview", signal, await fishInput(request, signal, 32 * 1024), await fishKey()));
			if (!isFishPreviewId(result.id)) throw invalidResponse;
			return reply({ id: result.id }, 201);
		}, limits.fishPreviewTimeoutMs),
		fishAudio: route(async (request, signal) => {
			const id = new URL(request.url).searchParams.get("id");
			if (!isFishPreviewId(id)) throw invalidInput;
			const response = await transport(new URL("/fish/preview/" + id, endpoint), {
				signal,
				redirect: "error",
				headers: { "x-avatar-token": token }
			});
			if (!response.ok || response.headers.get("content-type") !== "audio/wav") {
				await response.body?.cancel();
				throw fishFailure(response) ?? invalidResponse;
			}
			const contentLength = response.headers.get("content-length");
			return new Response(response.body, { headers: {
				"content-type": "audio/wav",
				"cache-control": "no-store",
				"x-content-type-options": "nosniff",
				...contentLength && { "content-length": contentLength }
			} });
		}),
		fishPresets: route(async (request, signal) => {
			const presets = await upstream("/fish/presets", signal, request.method === "POST" ? await fishInput(request, signal, 4 * 1024) : void 0);
			if (!Array.isArray(presets)) throw invalidResponse;
			return reply(presets);
		}),
		submit: route(async (request, signal) => {
			if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") throw invalidInput;
			const maxBodyBytes = Math.ceil(limits.maxUploadBytes / 3) * 4 + 32 * 1024;
			if (Number(request.headers.get("content-length")) > maxBodyBytes) throw uploadTooLarge;
			const { text, voice, voiceKind, media, previewId, expression = "natural" } = record(await readJson(request, maxBodyBytes, uploadTooLarge, invalidInput, signal));
			if (typeof text !== "string" || !text.trim() || text.length > 4e3 || expression !== "natural" && expression !== "expressive" || voiceKind !== void 0 && voiceKind !== "builtin" && voiceKind !== "clone") throw invalidInput;
			if (previewId === void 0 ? typeof voice !== "string" : !isFishPreviewId(previewId) || voice !== void 0 || voiceKind !== void 0) throw invalidInput;
			const video_b64 = decodeMedia(media, limits.maxUploadBytes);
			const health = record(await upstream("/health", signal));
			if (health.ltx_direct !== true) throw notReady;
			if (expression === "expressive" && health.ltx_expressive !== true) throw new RouteFailure("expressiveUnavailable", 409);
			const localVoice = previewId === void 0 ? voicesOf(await upstream("/voices", signal)).find((candidate) => candidate.id === voice && (voiceKind === void 0 || candidate.kind === voiceKind)) : void 0;
			if (previewId === void 0 && !localVoice) throw new RouteFailure("invalidVoice", 400);
			const result = record(await upstream("/jobs", signal, {
				text: text.trim(),
				video_b64,
				engine: "ltx_direct",
				expression,
				...previewId !== void 0 && { preview_id: previewId },
				...localVoice && {
					avatar_key: "harness",
					voice_id: localVoice.id,
					language: "Chinese"
				},
				...localVoice?.kind === "clone" && {
					voice_profile: localVoice.id,
					reference_text: localVoice.reference
				}
			}));
			if (!isJobId(result.job_id)) throw invalidResponse;
			return reply({ id: result.job_id }, 202);
		}),
		status: route(async (request, signal) => {
			return reply(jobOf(await upstream("/jobs/" + jobId(request), signal)));
		}),
		video: route(async (request, signal) => {
			const id = jobId(request);
			const range = request.headers.get("range");
			const response = await transport(new URL("/jobs/" + id + "/video", endpoint), {
				signal,
				redirect: "error",
				headers: {
					"x-avatar-token": token,
					...range === null ? {} : { range }
				}
			});
			if (response.status === 416) {
				const contentRange = response.headers.get("content-range");
				await response.body?.cancel();
				return new Response(null, {
					status: 416,
					...contentRange && { headers: { "content-range": contentRange } }
				});
			}
			if (!response.ok || response.headers.get("content-type") !== "video/mp4") {
				await response.body?.cancel();
				if (response.status === 404) throw missingJob;
				throw invalidResponse;
			}
			const headers = new Headers({
				"content-type": "video/mp4",
				"cache-control": "no-store",
				"x-content-type-options": "nosniff"
			});
			for (const header of [
				"accept-ranges",
				"content-length",
				"content-range"
			]) {
				const value = response.headers.get(header);
				if (value !== null) headers.set(header, value);
			}
			return new Response(response.body, {
				status: response.status,
				headers
			});
		})
	};
}
//#endregion
//#region lib/types/worker.js
/**
* Wait for the worker's loopback listener or its startup failure.
* @param worker - process with a piped readiness frame.
* @param signal - activation cancellation and startup deadline.
* @returns The assigned port.
*/
async function readPort(worker, signal) {
	const output = worker.stdout;
	if (!output) throw new Error("digital-human: worker stdout is unavailable");
	signal.throwIfAborted();
	const ready = Promise.withResolvers();
	let data = "";
	const onData = (chunk) => {
		data += chunk.toString("utf8");
		if (data.length > 1024) {
			ready.reject(/* @__PURE__ */ new Error("digital-human: invalid readiness frame"));
			return;
		}
		const newline = data.indexOf("\n");
		if (newline < 0) return;
		try {
			const frame = JSON.parse(data.slice(0, newline));
			if (frame && typeof frame === "object" && "port" in frame && typeof frame.port === "number" && Number.isInteger(frame.port) && frame.port > 0 && frame.port <= 65535) {
				ready.resolve(frame.port);
				return;
			}
			ready.reject(/* @__PURE__ */ new Error("digital-human: invalid worker port"));
		} catch (error) {
			ready.reject(error);
		}
	};
	const abort = () => ready.reject(signal.reason);
	output.on("data", onData);
	output.on("error", ready.reject);
	signal.addEventListener("abort", abort, { once: true });
	worker.done.then(() => ready.reject(/* @__PURE__ */ new Error("digital-human: worker exited during startup")), ready.reject);
	try {
		return await ready.promise;
	} finally {
		output.off("data", onData);
		output.off("error", ready.reject);
		signal.removeEventListener("abort", abort);
		output.resume();
	}
}
//#endregion
//#region lib/types/index.js
/** Mount the optional LTX-2.5 workbench and its migrated local runtime. */
/** Loader entry and plugin inventory identity. */
const name = "digital-human";
/** Host services that own credentials, authenticated routing and child process ranges. */
const inject = [
	"connection",
	"credentials",
	"subprocess"
];
/** Validate the optional runtime location and resource limits. */
const Config = z.object({
	runtimeDirectory: z.string(),
	runtimePath: z.string().default([
		"/opt/homebrew/bin",
		"/usr/bin",
		"/bin",
		"/usr/sbin",
		"/sbin"
	].join(delimiter)),
	startupTimeoutMs: z.number().step(1).min(1e3).max(12e4).default(3e4),
	requestTimeoutMs: z.number().step(1).min(1e3).max(3e5).default(6e4),
	fishPreviewTimeoutMs: z.number().step(1).min(1e3).max(9e5).default(3e5),
	renderMaxEdge: z.number().step(64).min(256).max(2048).default(1024),
	renderMaxPixels: z.number().step(1).min(256 * 256).max(2048 * 2048).default(768 * 768),
	defaultExample: z.union([z.object({
		referenceFile: z.string().pattern(/\.(png|jpe?g)$/i).required(),
		script: z.string().pattern(/\S/u).max(maxScriptLength).required(),
		voiceId: z.string().pattern(/\S/u).required(),
		jobId: z.string().pattern(/^[a-f0-9]{32}$/u).required()
	}), z.const(null)]),
	maxUploadBytes: z.number().step(1).min(1).max(32 * 1024 * 1024).default(10 * 1024 * 1024),
	graceMs: z.number().step(1).min(100).max(3e4).default(3e3)
});
/**
* Start the migrated voice and render workers and expose owner-only routes.
* Unload cancels unfinished generation, waits for both process ranges and
* keeps finished MP4 files in the project output directory.
* @param ctx - Host context owning the routes and process lifetime.
* @param config - validated deployment paths and resource limits.
*/
async function apply(ctx, config) {
	const root = config.runtimeDirectory ?? dshHomePath("digital-human");
	if (!isAbsolute(root)) throw new Error("digital-human: runtimeDirectory must be an absolute path");
	const scripts = fileURLToPath(new URL("../runtime/", import.meta.url));
	const engine = join(root, "hey-gen", "musetalk-mac");
	const qwen = join(root, "qwen-tts");
	const output = join(root, "hey-gen", "outputs");
	const enginePython = join(engine, ".venv", "bin", "python");
	const qwenPython = join(qwen, ".venv", "bin", "python");
	const initializing = await stat(join(root, ".dsh-runtime-init-v1")).catch((error) => {
		if (!isMissingFile(error)) throw error;
	});
	try {
		await Promise.all([
			access(enginePython, constants.X_OK),
			access(qwenPython, constants.X_OK),
			access(join(engine, "local_ltx.py")),
			access(join(qwen, "server.py")),
			...initializing ? [access(join(root, ".dsh-runtime-ready-v1"))] : []
		]);
	} catch (error) {
		if (!isMissingFile(error)) throw error;
		const quote = (path) => "'" + path.replaceAll("'", "'\\''") + "'";
		const initializeCommand = "python3 " + quote(join(scripts, "init-runtime.py")) + " --root " + quote(root);
		ctx.effect(() => ctx.connection.fetch.register({
			path: setupPath,
			methods: ["GET"],
			requestBody: "buffered",
			fetch: async () => Response.json({
				direct: false,
				expressive: false,
				voices: [],
				fish: false,
				maxUploadBytes: config.maxUploadBytes,
				initializeCommand
			}, { headers: { "cache-control": "no-store" } })
		}), "digital-human: first-run setup");
		return;
	}
	const example = config.defaultExample ? await prepareExample(config.defaultExample, config.maxUploadBytes).catch((error) => {
		if (!isMissingFile(error)) throw error;
	}) : void 0;
	await mkdir(output, { recursive: true });
	const lifetime = new AbortController();
	const startup = AbortSignal.any([lifetime.signal, AbortSignal.timeout(config.startupTimeoutMs)]);
	const workers = [];
	const stop = async () => {
		lifetime.abort();
		const settled = await Promise.allSettled(workers.map((worker) => worker.waitForExit()));
		const failures = [];
		for (const result of settled) if (result.status === "rejected") failures.push(result.reason);
		if (failures.length) throw new AggregateError(failures, "digital-human: could not confirm all worker processes stopped");
	};
	ctx.effect(() => stop, "digital-human: local workers");
	const ttsKey = randomBytes(32).toString("hex");
	const renderToken = randomBytes(32).toString("hex");
	const env = {
		PATH: config.runtimePath,
		HF_HUB_CACHE: join(root, "huggingface", "hub"),
		HF_HUB_OFFLINE: "1",
		HF_HUB_DISABLE_XET: "1",
		NO_PROXY: "*",
		no_proxy: "*"
	};
	async function launch(python, script, cwd, options) {
		const worker = ctx.subprocess.spawn({
			argv: [
				python,
				"-B",
				"-u",
				join(scripts, script)
			],
			cwd,
			env: {
				...env,
				...options
			},
			stdio: {
				stdin: "ignore",
				stdout: "pipe",
				stderr: "inherit"
			},
			graceMs: config.graceMs,
			signal: lifetime.signal
		});
		workers.push(worker);
		return readPort(worker, startup);
	}
	try {
		const voicePort = await launch(qwenPython, "qwen.py", qwen, {
			DSH_AVATAR_QWEN: qwen,
			DSH_AVATAR_TTS_KEY: ttsKey
		});
		const voiceEndpoint = new URL(`http://127.0.0.1:${String(voicePort)}/${ttsKey}/`);
		const renderNoProxy = [
			process.env.no_proxy ?? process.env.NO_PROXY,
			"127.0.0.1",
			"localhost"
		].filter(Boolean).join(",");
		const port = await launch(enginePython, "render.py", engine, {
			DSH_AVATAR_ENGINE: engine,
			DSH_AVATAR_OUTPUT: output,
			DSH_AVATAR_RENDER_TOKEN: renderToken,
			QWEN_TTS_ENDPOINT: voiceEndpoint.href,
			NO_PROXY: renderNoProxy,
			no_proxy: renderNoProxy,
			DSH_AVATAR_FISH_PRESETS: join(root, "fish-audio.sqlite"),
			DSH_AVATAR_FISH_TIMEOUT: String(config.fishPreviewTimeoutMs / 1e3),
			DSH_AVATAR_RENDER_MAX_EDGE: String(config.renderMaxEdge),
			DSH_AVATAR_RENDER_MAX_PIXELS: String(config.renderMaxPixels)
		});
		const ref = credentialRef(fishCredentialRef);
		const routes = createRoutes(new URL(`http://127.0.0.1:${String(port)}`), voiceEndpoint, config, lifetime.signal, renderToken, fetch, async () => (await ctx.credentials.resolve(ref))?.value.trim(), example);
		ctx.connection.fetch.register({
			path: setupPath,
			methods: ["GET"],
			requestBody: "buffered",
			fetch: routes.setup
		});
		if (example) ctx.connection.fetch.register({
			path: exampleReferencePath,
			methods: ["GET"],
			requestBody: "buffered",
			fetch: routes.exampleReference
		});
		ctx.connection.fetch.register({
			path: cloneVoicesPath,
			methods: ["GET"],
			requestBody: "buffered",
			fetch: routes.listClones
		});
		ctx.connection.fetch.register({
			path: editVoicePath,
			methods: ["POST"],
			requestBody: "streaming",
			fetch: routes.editVoice
		});
		ctx.connection.fetch.register({
			path: voicePath,
			methods: ["POST"],
			requestBody: "streaming",
			fetch: routes.createVoice
		});
		ctx.connection.fetch.register({
			path: jobsPath,
			methods: ["POST"],
			requestBody: "streaming",
			fetch: routes.submit
		});
		ctx.connection.fetch.register({
			path: statusPath,
			methods: ["GET"],
			requestBody: "buffered",
			fetch: routes.status
		});
		ctx.connection.fetch.register({
			path: videoPath,
			methods: ["GET"],
			requestBody: "buffered",
			fetch: routes.video
		});
		ctx.connection.fetch.register({
			path: fishPreviewPath,
			methods: ["POST"],
			requestBody: "streaming",
			fetch: routes.previewFish
		});
		ctx.connection.fetch.register({
			path: fishAudioPath,
			methods: ["GET"],
			requestBody: "buffered",
			fetch: routes.fishAudio
		});
		ctx.connection.fetch.register({
			path: fishPresetsPath,
			methods: ["GET", "POST"],
			requestBody: "buffered",
			fetch: routes.fishPresets
		});
	} catch (error) {
		await stop();
		throw new Error("digital-human: local runtime failed to start. Check the migrated Python environments and worker logs", { cause: error });
	}
}
function isMissingFile(error) {
	return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
}
async function prepareExample(config, limit) {
	const { referenceFile, jobId, script, voiceId } = config;
	if (!isAbsolute(referenceFile) || !isJobId(jobId)) throw new Error("digital-human: the default example requires an absolute referenceFile and a completed jobId");
	const metadata = await stat(referenceFile);
	if (!metadata.isFile() || !metadata.size || metadata.size > limit) throw new Error("digital-human: the default example reference must be an image within the upload limit");
	const bytes = await readFile(referenceFile);
	const png = bytes.subarray(0, 8).equals(Buffer.from([
		137,
		80,
		78,
		71,
		13,
		10,
		26,
		10
	]));
	const jpeg = bytes.subarray(0, 3).equals(Buffer.from([
		255,
		216,
		255
	]));
	const referenceName = basename(referenceFile);
	const isPng = /\.png$/i.test(referenceName);
	if (bytes.length > limit || !(isPng ? png : jpeg)) throw new Error("digital-human: the default example reference must be a PNG or JPEG within the upload limit");
	return {
		details: {
			referenceName,
			script,
			voiceId,
			jobId
		},
		reference: new Blob([bytes], { type: isPng ? "image/png" : "image/jpeg" })
	};
}
//#endregion
export { Config, apply, inject, name };
