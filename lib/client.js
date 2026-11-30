window.__ModuleLoader__.load({
	id: "@deepseek-ai/dsh-digital-human",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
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
		* Check an opaque Fish Audio voice identifier before passing it in a URL.
		* @param value - Untrusted identifier.
		* @returns Whether it is a safe identifier.
		*/
		function isFishVoiceId(value) {
			return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
		}
		/**
		* Check a Fish Audio model ID or a saved local reference selection.
		* @param value - The selection entered or restored from a preset.
		* @returns Whether Fish Audio can resolve this selection.
		*/
		function isFishVoiceSelection(value) {
			return isFishVoiceId(value) || typeof value === "string" && /^local:[a-f0-9]{12}$/.test(value);
		}
		/** Maximum reference transcript length in UTF-16 code units. */
		const maxVoiceTranscriptLength = 4e3;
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
		/** Create a Fish Audio preview. */
		const fishPreviewPath = "/api/digital-human/fish-preview";
		/** List and save named Fish Audio presets on this installation. */
		const fishPresetsPath = "/api/digital-human/fish-presets";
		/** Reference shared by the DSH Settings section and the preview route. */
		const fishCredentialRef = "FISH_AUDIO_API_KEY";
		/** Largest script accepted by the workbench, in UTF-16 code units. */
		const maxScriptLength = 4e3;
		/** Supported hosted Fish Audio models with inline emotion cues. */
		const fishModels = [
			"s2.1-pro",
			"s2.1-pro-free",
			"s2-pro"
		];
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
		//#region lib/types/client/FishSettings.js
		/** Manage the Fish Audio credential from the Harness Settings dialog. */
		/**
		* Render the host-owned secret's presence and write controls.
		* @param props - Localized copy and credential operations.
		* @returns The Fish Audio Settings section.
		*/
		function FishSettings({ t, credentials }) {
			const id = (0, react.useId)();
			const [status, setStatus] = (0, react.useState)();
			const [key, setKey] = (0, react.useState)("");
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)();
			const [attempt, setAttempt] = (0, react.useState)(0);
			const [notice, setNotice] = (0, react.useState)();
			(0, react.useEffect)(() => {
				let current = true;
				credentials.read().then((value) => {
					if (!current) return;
					setStatus(value);
					setError(void 0);
				}, () => {
					if (current) setError("fishKeyReadError");
				});
				return () => {
					current = false;
				};
			}, [attempt, credentials]);
			async function update(value) {
				setBusy(true);
				setError(void 0);
				setNotice(void 0);
				try {
					await credentials.write(value);
				} catch (_error) {
					setError("fishKeyWriteError");
					return;
				} finally {
					setBusy(false);
				}
				setKey("");
				setStatus(void 0);
				setAttempt((count) => count + 1);
				setNotice(value === null ? "fishKeyRemoved" : "fishKeySaved");
			}
			const valid = /^[!-~]{1,4096}$/.test(key.trim());
			const disabled = busy || status?.writable !== true;
			const stateLabel = status?.configured === true ? t(status.source === "file" ? "fishKeyStored" : "fishKeyExternal") : status === void 0 ? t(error === "fishKeyReadError" ? "fishKeyUnknown" : "fishKeyLoading") : t("fishKeyUnset");
			return (0, react_jsx_runtime.jsxs)("form", {
				className: "dsh-avatar-fish-settings",
				onSubmit: (event) => {
					event.preventDefault();
					if (!disabled && valid) update(key.trim());
				},
				children: [
					(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.SettingsSecretField, {
						id,
						label: t("fishKeyLabel"),
						hint: t("fishKeyHint"),
						configured: status?.configured === true,
						stateLabel,
						text: key,
						disabled,
						onEdit: (value) => {
							setKey(value);
						}
					}),
					(0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-voice-actions",
						children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "submit",
							variant: "primary",
							disabled: disabled || !valid,
							children: t("fishKeySave")
						}), status?.source === "file" && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							disabled,
							onClick: () => {
								update(null);
							},
							children: t("fishKeyRemove")
						})]
					}),
					error && (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-voice-actions",
						children: [(0, react_jsx_runtime.jsx)("p", {
							className: "dsh-avatar-error",
							role: "alert",
							children: t(error)
						}), error === "fishKeyReadError" && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							onClick: () => {
								setAttempt((count) => count + 1);
							},
							children: t("retry")
						})]
					}),
					notice && (0, react_jsx_runtime.jsx)("span", {
						role: "status",
						children: t(notice)
					})
				]
			});
		}
		//#endregion
		//#region lib/types/client/locales.js
		/** Workbench copy for the Harness locale service. */
		const ns = "digital-human";
		/** English fallback and Simplified Chinese dictionaries. */
		const dictionaries = {
			en: {
				title: "Digital human",
				initializeTitle: "Set up the local renderer",
				initializeHint: "On the Apple silicon Mac running Harness, open Terminal and run the command below to install the speech and video runtimes and download their models.",
				initializeCommand: "Installation command",
				initializeFinish: "When installation finishes, disable and re-enable Digital human in Plugins, then reopen the workbench.",
				engine: "LTX‑2.5 full-frame generation",
				ready: "Local renderer ready",
				notReady: "LTX‑2.5 is unavailable. Start the local renderer and retry.",
				loading: "Checking the local renderer…",
				noVoices: "No local voices are available. Check Qwen TTS and retry.",
				source: "Character reference",
				sourceHint: "PNG, JPEG, MP4 or MOV. Video uses the first frame.",
				sourceEmpty: "Choose a reference image or video",
				choose: "Choose file",
				script: "Script",
				placeholder: "Enter what the character should say",
				voice: "Voice",
				voiceProvider: "Speech provider",
				qwenProvider: "Qwen (local)",
				fishProvider: "Fish Audio (cloud)",
				fishReferenceId: "Fish Audio voice ID",
				fishCloneVoice: "Add a Fish Audio clone",
				fishManageVoices: "Manage Fish Audio voices",
				fishOwnedVoices: "My Fish Audio voices",
				fishChooseOwnedVoice: "Choose an owned voice or enter an ID",
				fishVoiceSelection: "Fish Audio voice",
				fishLocalReferences: "Local voice references",
				fishVoiceStorage: "Voice storage",
				fishLocalStorage: "Local reference audio",
				fishCloudStorage: "Fish Audio private model (workspace permission required)",
				fishLocalReferenceHint: "Save the recording on this Mac. Fish Audio receives a copy with each speech preview.",
				fishLocalReferenceUseHint: "The selected local recording and transcript are sent to Fish Audio when you preview speech.",
				fishMissingReferenceHint: "Add a cloned voice or choose a saved local reference to preview your voice.",
				fishSaveLocalReference: "Save this recording as a local reference",
				fishCloneUploadHint: "The recording and transcript will be sent to Fish Audio to create a private voice.",
				fishDeleteCloneHint: "Delete “{name}” from your Fish Audio workspace?",
				fishVoiceProcessing: "The clone is getting ready. Refresh the voice list to check.",
				fishVoiceFailed: "Fish Audio could not train this voice. Try cloning from a clearer recording.",
				fishClonePermission: "Fish Audio denied this operation. Check the workspace’s voice permissions and plan.",
				fishVoiceLibraryFailed: "Could not load your Fish Audio voices. Refresh the list to try again.",
				fishEmotion: "Emotion cue",
				fishCalm: "Calm narration",
				fishConfident: "Confident introduction",
				fishExcited: "Excited opening",
				fishAdvanced: "Advanced speech settings",
				fishModel: "Model",
				fishFreeModel: "{model} (free tier)",
				fishPaidModel: "{model} (pay as you go)",
				fishSpeed: "Speaking speed",
				fishTemperature: "Temperature",
				fishTopP: "Top-p",
				fishPresets: "Speech presets",
				fishChoosePreset: "Choose a saved preset",
				fishNoPresets: "No saved presets",
				fishPresetName: "Preset name",
				fishPreview: "Preview speech",
				fishPreviewing: "Preparing speech…",
				fishListen: "Fish Audio speech preview",
				fishSavePreset: "Save preset",
				fishUpdatePreset: "Update preset",
				fishPresetSaved: "Preset saved",
				generateWithFishPreview: "Generate video with this audio",
				fishNotConfigured: "Add your Fish Audio API key in Settings → Digital human.",
				fishKeyLabel: "Fish Audio API key",
				fishKeyHint: "The saved key is used the next time you preview Fish Audio speech.",
				fishKeyStored: "Saved",
				fishKeyExternal: "From the launch environment",
				fishKeyUnset: "Unconfigured",
				fishKeyLoading: "Checking key status…",
				fishKeyUnknown: "Status unavailable",
				fishKeySave: "Save key",
				fishKeyRemove: "Remove saved key",
				fishKeySaved: "Fish Audio key saved",
				fishKeyRemoved: "Saved Fish Audio key removed",
				fishKeyReadError: "Could not load the Fish Audio key status. Try again.",
				fishKeyWriteError: "Could not confirm the key change. Reopen Settings to check the saved status.",
				fishAuth: "Fish Audio rejected the API key. Check the key and voice access.",
				fishCredit: "Fish Audio could not bill this request. Check your plan or choose the free model.",
				fishBusy: "Fish Audio is busy. Wait briefly before trying again.",
				fishUnavailable: "Could not generate Fish Audio speech. Check the connection or try a shorter script.",
				fishVoice: "Fish Audio rejected the request. Check the voice ID and model.",
				fishInvalidSettings: "Check the Fish Audio voice, emotion cue and speech settings.",
				fishPreviewMissing: "The audio preview is unavailable. Preview the speech again.",
				fishPreviewStale: "The script has changed. Preview the updated speech before generating video.",
				fishPreviewTooLong: "The speech exceeded the audio limit. Try a shorter script or a faster speaking speed.",
				fishPresetSaveUnknown: "Could not confirm the save. Reload the preset list to check the saved settings.",
				fishPresetsUnavailable: "Could not load the local speech presets. Retry or check the preset database.",
				builtin: "Qwen voices",
				clone: "Cloned voices",
				cloneVoice: "Add a cloned voice",
				manageVoices: "Manage voices",
				closeVoiceLibrary: "Close voice library",
				voiceLibraryLoading: "Loading cloned voices…",
				voiceLibraryFailed: "Could not load cloned voices. Check Qwen TTS and retry.",
				emptyCloneLibrary: "No cloned voices yet.",
				closeLibrary: "Done",
				renameVoice: "Rename",
				deleteVoice: "Delete",
				renameClone: "Rename cloned voice",
				deleteClone: "Delete cloned voice",
				deleteCloneHint: "Delete “{name}” and its reference recording?",
				saveVoiceName: "Save name",
				confirmDeleteVoice: "Delete voice",
				changeVoicePending: "Saving…",
				deleteVoicePending: "Deleting…",
				refreshVoiceLibrary: "Refresh list",
				invalidVoiceName: "Enter a voice name of up to 80 characters.",
				voiceMissing: "This voice has already been removed. Refresh the list.",
				voiceInUse: "This voice is in use. Wait for the video to finish before deleting it.",
				voiceChangeUnknown: "Could not confirm the change. Refresh the list to check the result.",
				voiceName: "Voice name",
				voiceRecording: "Reference recording",
				chooseVoiceFile: "Choose audio",
				startVoiceRecording: "Start recording",
				recordAgain: "Record again",
				stopVoiceRecording: "Stop recording",
				openingMicrophone: "Waiting for microphone access…",
				voiceRecordingActive: "Recording",
				finishingVoiceRecording: "Preparing recording…",
				referenceAudioPreview: "Listen to reference audio",
				microphoneUnavailable: "Microphone recording is unavailable here. Open Harness on localhost or HTTPS, or choose an audio file.",
				microphoneDenied: "Microphone access was blocked. Allow it in browser settings or choose an audio file.",
				microphoneMissing: "No microphone was found. Connect one or choose an audio file.",
				recordingFailed: "Recording did not finish. Start again or choose an audio file.",
				recordingEmpty: "The recording is empty. Try recording again.",
				voiceRecordingHint: "Use a clear recording with one speaker. WAV, MP3, M4A, FLAC, WebM, OGG, MP4 or CAF, up to 20 MB.",
				voiceTranscript: "Recording transcript",
				voiceTranscriptHint: "Enter the exact words spoken in the recording.",
				useClonedVoice: "Save and use voice",
				savingVoice: "Saving voice…",
				closeVoiceDialog: "Close voice cloning",
				cancelVoice: "Cancel",
				invalidVoiceFields: "Enter a voice name and the words spoken in the recording.",
				invalidVoiceAudio: "Choose a reference recording in a supported format.",
				voiceAudioTooLarge: "The reference recording exceeds 20 MB.",
				voiceSaveUnknown: "Could not confirm the save. Close this dialog and check your cloned voices before trying again.",
				expression: "Expression",
				natural: "Natural",
				expressive: "Expressive",
				expressiveUnavailable: "Expressive mode is unavailable. Try Natural.",
				generate: "Generate video",
				starting: "Submitting…",
				output: "Preview",
				outputEmpty: "Your generated video will appear here.",
				download: "Download MP4",
				previewFailed: "Could not load the preview. Try downloading the MP4.",
				retry: "Retry",
				queued: "Waiting for the renderer",
				avatar: "Preparing the reference frame",
				voiceStage: "Synthesizing speech",
				lipsync: "Rendering the video",
				mux: "Saving the video",
				complete: "Video ready",
				renderFailed: "Generation failed. Check the character reference and selected voice, then try again.",
				invalidInput: "Check the script and generation options.",
				invalidMedia: "Choose a PNG, JPEG, MP4, or MOV file.",
				uploadTooLarge: "The reference file exceeds the upload limit.",
				invalidVoice: "That voice is unavailable. Refresh the voice list and choose a voice.",
				unavailable: "Could not reach the local renderer. Check the service and retry.",
				submitUnknown: "Could not confirm submission. Check the local renderer before trying again.",
				missingJob: "The renderer no longer has this job. Check its output folder or start a new render.",
				invalidResponse: "The renderer returned an unreadable result. Check the local output folder.",
				engineBusy: "The renderer is busy with another video. Try again when it finishes.",
				sessionExpired: "The Harness session expired. Reopen Harness and try again."
			},
			zh: {
				title: "数字人",
				initializeTitle: "初始化本机生成服务",
				initializeHint: "在运行 Harness 的 Apple 芯片 Mac 上打开终端，执行以下命令，安装语音和视频运行环境并下载模型。",
				initializeCommand: "安装命令",
				initializeFinish: "安装完成后，在插件管理中关闭并重新启用「数字人」，然后重新打开工作台。",
				engine: "LTX‑2.5 整帧生成",
				ready: "本机生成服务已就绪",
				notReady: "LTX‑2.5 暂不可用，请启动本机生成服务后重试",
				loading: "正在检查本机生成服务…",
				noVoices: "暂无本机音色，请检查 Qwen TTS 后重试",
				source: "人物素材",
				sourceHint: "支持 PNG、JPEG、MP4、MOV。视频取首帧作为参考。",
				sourceEmpty: "选择一张人物照片或一段视频",
				choose: "选择文件",
				script: "口播文案",
				placeholder: "输入你希望数字人说的话",
				voice: "音色",
				voiceProvider: "配音引擎",
				qwenProvider: "Qwen（本机）",
				fishProvider: "Fish Audio（云端）",
				fishReferenceId: "Fish Audio 音色 ID",
				fishCloneVoice: "新增 Fish Audio 克隆音色",
				fishManageVoices: "管理 Fish Audio 音色",
				fishOwnedVoices: "我的 Fish Audio 音色",
				fishChooseOwnedVoice: "选择已有音色或填写音色 ID",
				fishVoiceSelection: "Fish Audio 音色",
				fishLocalReferences: "本机参考音色",
				fishVoiceStorage: "音色保存方式",
				fishLocalStorage: "本机保存参考录音",
				fishCloudStorage: "Fish Audio 私有模型（需要工作区权限）",
				fishLocalReferenceHint: "录音保存在这台 Mac，生成试听时会随请求发送给 Fish Audio。",
				fishLocalReferenceUseHint: "生成试听时，会把所选本机录音和原文发送给 Fish Audio",
				fishMissingReferenceHint: "请新增克隆音色或选择已有的本机参考音色，再生成试听",
				fishSaveLocalReference: "将这段录音保存为本机参考音色",
				fishCloneUploadHint: "录音及原文会发送到 Fish Audio，用于创建私有音色。",
				fishDeleteCloneHint: "从 Fish Audio 工作区删除「{name}」？",
				fishVoiceProcessing: "音色正在准备中，请刷新列表查看状态",
				fishVoiceFailed: "Fish Audio 克隆失败，请用更清晰的录音重新克隆",
				fishClonePermission: "Fish Audio 拒绝了这次操作，请检查工作区的音色权限和套餐",
				fishVoiceLibraryFailed: "无法加载 Fish Audio 音色，请刷新列表重试",
				fishEmotion: "情绪提示词",
				fishCalm: "沉稳讲解",
				fishConfident: "自信介绍",
				fishExcited: "兴奋开场",
				fishAdvanced: "高级配音设置",
				fishModel: "模型",
				fishFreeModel: "{model}（免费档）",
				fishPaidModel: "{model}（按量计费）",
				fishSpeed: "语速",
				fishTemperature: "采样温度",
				fishTopP: "Top-p",
				fishPresets: "配音预设",
				fishChoosePreset: "选择已保存的预设",
				fishNoPresets: "暂无配音预设",
				fishPresetName: "预设名称",
				fishPreview: "生成试听",
				fishPreviewing: "正在合成配音…",
				fishListen: "试听 Fish Audio 配音",
				fishSavePreset: "保存预设",
				fishUpdatePreset: "更新预设",
				fishPresetSaved: "预设已保存",
				generateWithFishPreview: "用这份配音生成视频",
				fishNotConfigured: "请打开「设置 → 数字人」，填写 Fish Audio API Key",
				fishKeyLabel: "Fish Audio API Key",
				fishKeyHint: "保存后，下次生成 Fish Audio 试听时会使用这个密钥",
				fishKeyStored: "已保存",
				fishKeyExternal: "来自启动环境",
				fishKeyUnset: "未配置",
				fishKeyLoading: "正在读取密钥状态…",
				fishKeyUnknown: "无法确认状态",
				fishKeySave: "保存密钥",
				fishKeyRemove: "移除已保存密钥",
				fishKeySaved: "Fish Audio 密钥已保存",
				fishKeyRemoved: "已移除保存的 Fish Audio 密钥",
				fishKeyReadError: "无法读取 Fish Audio 密钥状态，请重试",
				fishKeyWriteError: "暂未确认密钥是否更新，请重新打开设置查看",
				fishAuth: "Fish Audio 未授权，请检查 API 密钥和音色访问权限",
				fishCredit: "Fish Audio 无法扣费，请检查套餐或选择免费模型",
				fishBusy: "Fish Audio 正忙，请稍后重试",
				fishUnavailable: "Fish Audio 配音生成失败，请检查网络或缩短文案后重试",
				fishVoice: "Fish Audio 拒绝了配音请求，请检查音色 ID 和模型",
				fishInvalidSettings: "请检查 Fish Audio 音色、情绪提示词和配音参数",
				fishPreviewMissing: "试听音频已不可用，请重新生成试听",
				fishPreviewStale: "文案已修改，请先为新文案生成试听",
				fishPreviewTooLong: "配音超过时长限制，请缩短文案或调快语速",
				fishPresetSaveUnknown: "保存结果未确认，请刷新预设列表查看",
				fishPresetsUnavailable: "无法加载本机配音预设，请重试或检查预设数据库",
				builtin: "Qwen 内置音色",
				clone: "已保存的克隆音色",
				cloneVoice: "新增克隆音色",
				manageVoices: "管理音色",
				closeVoiceLibrary: "关闭音色管理",
				voiceLibraryLoading: "正在加载克隆音色…",
				voiceLibraryFailed: "无法加载克隆音色，请检查 Qwen TTS 后重试",
				emptyCloneLibrary: "暂无克隆音色",
				closeLibrary: "完成",
				renameVoice: "重命名",
				deleteVoice: "删除",
				renameClone: "重命名克隆音色",
				deleteClone: "删除克隆音色",
				deleteCloneHint: "删除「{name}」和它的参考录音？",
				saveVoiceName: "保存名称",
				confirmDeleteVoice: "删除音色",
				changeVoicePending: "正在保存…",
				deleteVoicePending: "正在删除…",
				refreshVoiceLibrary: "刷新列表",
				invalidVoiceName: "请输入音色名称，最长 80 个字符",
				voiceMissing: "该音色已被移除，请刷新列表",
				voiceInUse: "此音色正在用于生成视频，请在生成结束后删除",
				voiceChangeUnknown: "暂未确认操作结果，请刷新列表查看",
				voiceName: "音色名称",
				voiceRecording: "参考录音",
				chooseVoiceFile: "选择音频",
				startVoiceRecording: "开始录音",
				recordAgain: "重新录音",
				stopVoiceRecording: "停止录音",
				openingMicrophone: "正在等待麦克风授权…",
				voiceRecordingActive: "录音中",
				finishingVoiceRecording: "正在整理录音…",
				referenceAudioPreview: "试听参考录音",
				microphoneUnavailable: "当前页面无法录音，请用本机地址或 HTTPS 打开 Harness，或选择音频文件",
				microphoneDenied: "麦克风权限被拒绝，可在浏览器设置中允许麦克风，或选择音频文件",
				microphoneMissing: "未找到麦克风，请连接麦克风或选择音频文件",
				recordingFailed: "录音未完成，请重新录音或选择音频文件",
				recordingEmpty: "没录到声音，请重新录音",
				voiceRecordingHint: "请选用清晰的单人录音，支持 WAV、MP3、M4A、FLAC、WebM、OGG、MP4、CAF，最大 20 MB。",
				voiceTranscript: "录音原文",
				voiceTranscriptHint: "按录音逐字填写这段话。",
				useClonedVoice: "保存并使用音色",
				savingVoice: "正在保存音色…",
				closeVoiceDialog: "关闭声音克隆",
				cancelVoice: "取消",
				invalidVoiceFields: "请填写音色名称和录音原文",
				invalidVoiceAudio: "请选择支持格式的参考录音",
				voiceAudioTooLarge: "参考录音超过 20 MB",
				voiceSaveUnknown: "暂未确认保存结果，请关闭窗口并检查克隆音色列表后再试",
				expression: "表情幅度",
				natural: "自然",
				expressive: "增强",
				expressiveUnavailable: "表情增强暂不可用，可以使用自然模式",
				generate: "生成视频",
				starting: "正在提交…",
				output: "成片预览",
				outputEmpty: "生成完成后，视频会显示在这里",
				download: "下载 MP4",
				previewFailed: "暂时无法加载预览，可以下载 MP4 查看",
				retry: "重试",
				queued: "等待生成",
				avatar: "准备人物参考帧",
				voiceStage: "合成语音",
				lipsync: "生成整帧视频",
				mux: "正在保存视频",
				complete: "视频生成完成",
				renderFailed: "生成失败，请检查人物素材和所选音色后重试",
				invalidInput: "请检查文案和生成选项",
				invalidMedia: "请选择 PNG、JPEG、MP4 或 MOV 文件",
				uploadTooLarge: "人物素材超出上传大小限制",
				invalidVoice: "该音色暂不可用，请刷新音色列表再选择",
				unavailable: "无法连接本机生成服务，请检查服务后重试",
				submitUnknown: "提交结果未确认，请先检查本机生成服务再重试",
				missingJob: "生成服务已找不到该任务，请查看本机输出目录或重新生成",
				invalidResponse: "成片数据无法读取，请查看本机输出目录",
				engineBusy: "本机正在生成另一条视频，请等它完成后再试",
				sessionExpired: "Harness 会话已过期，请重新打开 Harness 后再试"
			}
		};
		//#endregion
		var workbench_css_default = ".dsh-avatar-panel{height:100%;min-height:0;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:14px;overflow:auto;container-type:inline-size}.dsh-avatar-layout{max-width:1280px;margin-inline:auto;padding:32px 32px 48px}.dsh-avatar-heading{flex-wrap:wrap;justify-content:space-between;align-items:end;gap:12px;margin-bottom:32px;display:flex}.dsh-avatar-heading h1{margin:0 0 4px;font-size:18px;font-weight:500;line-height:1.2}.dsh-avatar-heading p,.dsh-avatar-screen p{color:var(--dsw-alias-label-secondary);margin:0}.dsh-avatar-initialize{max-width:720px}.dsh-avatar-initialize h2{margin:0}.dsh-avatar-initialize p{line-height:1.6}.dsh-avatar-initialize textarea{font-family:monospace}.dsh-avatar-readiness{flex-wrap:wrap;align-items:center;gap:8px;display:flex}.dsh-avatar-readiness>[role=status]{color:var(--dsw-alias-label-secondary)}.dsh-avatar-readiness>[data-ready=true]:before{content:\"\";vertical-align:1px;background:var(--dsw-alias-state-success-primary);border-radius:50%;width:6px;height:6px;margin-inline-end:7px;display:inline-block}.dsh-avatar-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:32px;display:grid}.dsh-avatar-card{background:var(--dsw-alias-bg-layer-1);min-width:0;box-shadow:none;border-radius:16px;gap:24px;padding:16px;display:grid}.dsh-avatar-field{gap:8px;min-width:0;display:grid}.dsh-avatar-label{justify-content:space-between;align-items:baseline;gap:8px;font-weight:500;display:flex}.dsh-avatar-field small{color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:400}.dsh-avatar-source{border:0;border-radius:12px;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;min-width:0;padding:8px 0;display:grid}.dsh-avatar-source :is(img,video){object-fit:cover;border-radius:8px;width:40px;height:40px}.dsh-avatar-source p{overflow-wrap:anywhere;margin:0 0 2px}.dsh-avatar-options{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:end;gap:12px;display:grid}.dsh-avatar-field :is(input,select,textarea){box-sizing:border-box;border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);width:100%;color:inherit;font:inherit;border-radius:12px;padding:8px 10px}.dsh-avatar-field select{min-height:36px}.dsh-avatar-field textarea{resize:vertical;min-height:124px}.dsh-avatar-field textarea::placeholder{color:var(--dsw-alias-label-secondary)}.dsh-avatar-field :is(input,select,textarea):focus-visible,.dsh-avatar-download:focus-visible{outline:2px solid var(--dsw-alias-label-secondary);outline-offset:2px}.dsh-avatar-actions{justify-content:flex-end;display:flex}.dsh-avatar-result h2{margin:0;font-size:18px;font-weight:500}.dsh-avatar-screen{aspect-ratio:4/3;background:var(--dsw-alias-bg-layer-2);min-height:235px;color:var(--dsw-alias-label-secondary);border-radius:12px;place-items:center;display:grid;overflow:hidden}.dsh-avatar-screen>div{text-align:center;justify-items:center;gap:8px;padding:12px;display:grid}.dsh-avatar-screen:has(video){aspect-ratio:auto;min-height:0}.dsh-avatar-screen video{width:min(100%, calc(max(320px, 100dvh - 220px) * var(--dsh-avatar-video-ratio)));height:auto;aspect-ratio:var(--dsh-avatar-video-ratio);object-fit:contain;background:#000;display:block}.dsh-avatar-result progress{width:100%;height:8px;accent-color:var(--dsw-alias-state-business-primary)}.dsh-avatar-error{color:var(--dsw-alias-state-error-primary);margin:0}.dsh-avatar-download{color:var(--dsw-alias-label-primary);text-underline-offset:3px;align-items:center;gap:8px;display:inline-flex}@container (width<=720px){.dsh-avatar-grid{grid-template-columns:minmax(0,1fr)}.dsh-avatar-layout{padding-inline:24px}}@container (width<=400px){.dsh-avatar-layout{padding:24px 16px 32px}.dsh-avatar-card{padding:12px}.dsh-avatar-source{grid-template-columns:auto minmax(0,1fr)}.dsh-avatar-source button{grid-column:2;justify-self:start}.dsh-avatar-options{grid-template-columns:minmax(0,1fr)}}.dsh-avatar-voice-form{gap:16px;min-width:0;display:grid}.dsh-avatar-voice-audio{border:0;margin:0;padding:0}.dsh-avatar-voice-audio legend{margin:0 0 6px;padding:0}.dsh-avatar-voice-actions{flex-wrap:wrap;gap:8px;display:flex}.dsh-avatar-voice-capture,.dsh-avatar-voice-preview{margin:0}.dsh-avatar-voice-preview{gap:4px;min-width:0;display:grid}.dsh-avatar-voice-preview span{overflow-wrap:anywhere}.dsh-avatar-voice-preview audio{width:100%}.dsh-avatar-voice-form textarea{min-height:82px}.dsh-avatar-voice-library{gap:8px;margin:0;padding:0;list-style:none;display:grid}.dsh-avatar-voice-library li{border:1px solid var(--dsw-alias-border-l3);border-radius:10px;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;display:flex}.dsh-avatar-voice-library li>span{overflow-wrap:anywhere;flex:8rem;min-width:0}.dsh-avatar-voice-question{overflow-wrap:anywhere;margin:0}.dsh-avatar-fish{grid-template-columns:minmax(0,1fr);gap:12px;min-width:0;display:grid}.dsh-avatar-fish-settings{gap:12px;min-width:0;display:grid}.dsh-avatar-fish-fields{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;display:grid}.dsh-avatar-fish .dsh-avatar-voice-preview{grid-template-columns:minmax(0,1fr)}.dsh-avatar-fish summary{cursor:pointer}.dsh-avatar-fish details[open]>.dsh-avatar-fish-fields{margin-top:10px}.dsh-avatar-fish-save{grid-template-columns:minmax(0,1fr) auto;align-items:end}@container (width<=400px){.dsh-avatar-fish-fields{grid-template-columns:minmax(0,1fr)}.dsh-avatar-fish-save button{justify-self:start}}";
		//#endregion
		//#region lib/types/client/api.js
		/** Same-origin browser calls to the workbench's authenticated Host routes. */
		/** A localized request failure. */
		var WorkbenchError = class extends Error {
			code;
			/** @param code - Copy key corresponding to the failure. */
			constructor(code) {
				super(code);
				this.code = code;
			}
		};
		const codes = new Set([
			"invalidInput",
			"invalidMedia",
			"uploadTooLarge",
			"notReady",
			"expressiveUnavailable",
			"invalidVoice",
			"unavailable",
			"missingJob",
			"invalidResponse",
			"engineBusy",
			"invalidVoiceFields",
			"invalidVoiceAudio",
			"voiceAudioTooLarge",
			"voiceSaveUnknown",
			"invalidVoiceName",
			"voiceMissing",
			"voiceInUse",
			"voiceChangeUnknown",
			...fishFailureCodes
		]);
		async function request(path, signal, body) {
			const endpoint = path.split("?")[0];
			const uncertain = endpoint === "/api/digital-human/voices" ? "voiceSaveUnknown" : endpoint === "/api/digital-human/edit-voice" ? "voiceChangeUnknown" : path === "/api/digital-human/fish-preview" ? "fishUnavailable" : path === "/api/digital-human/fish-presets" ? "fishPresetSaveUnknown" : "submitUnknown";
			const payload = body instanceof FormData ? { body } : {
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body)
			};
			let response;
			try {
				response = await fetch(path, {
					signal,
					cache: "no-store",
					credentials: "same-origin",
					...body && {
						method: "POST",
						...payload
					}
				});
			} catch (error) {
				if (signal.aborted) throw error;
				throw new WorkbenchError(body ? uncertain : "unavailable");
			}
			if (!response.ok) {
				const failure = await response.json().catch(() => ({}));
				if (typeof failure?.error === "string" && codes.has(failure.error)) {
					if (body && failure.error === "unavailable") throw new WorkbenchError(uncertain);
					throw new WorkbenchError(failure.error);
				}
				if (response.status === 401 || response.status === 403) throw new WorkbenchError("sessionExpired");
				throw new WorkbenchError(body ? uncertain : "unavailable");
			}
			return response;
		}
		function voiceEndpoint(path, provider) {
			return provider === "fish" ? path + "?provider=fish" : path;
		}
		/**
		* Check renderer readiness and load its voice list.
		* @param signal - cancels the request when the workbench closes.
		* @returns Current readiness and configuration.
		*/
		async function loadSetup(signal) {
			return (await request(setupPath, signal)).json();
		}
		/**
		* Load the configured example's reference so that it can be reused for generation.
		* @param name - Filename supplied by the workbench setup response.
		* @param signal - Cancels the download when the reference changes or the workbench closes.
		* @returns The image as a selectable reference file.
		*/
		async function loadExampleReference(name, signal) {
			const image = await (await request(exampleReferencePath, signal)).blob();
			return new File([image], name, { type: image.type });
		}
		/**
		* Submit one local render.
		* @param text - script read by the selected voice.
		* @param voice - Qwen voice selection or a completed Fish Audio preview ID.
		* @param expression - requested expression preset.
		* @param file - reference image or first-frame video.
		* @param signal - cancels submission before acknowledgement.
		* @returns The job identifier acknowledged by the renderer.
		*/
		async function submitJob(text, voice, expression, file, signal) {
			const bytes = new Uint8Array(await file.arrayBuffer());
			let binary = "";
			for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
			signal.throwIfAborted();
			const result = await (await request(jobsPath, signal, {
				text,
				expression,
				media: btoa(binary),
				...typeof voice === "string" ? { previewId: voice } : {
					voice: voice.id,
					voiceKind: voice.kind
				}
			})).json();
			if (!isJobId(result.id)) throw new WorkbenchError("submitUnknown");
			return result.id;
		}
		/**
		* Generate a complete Fish Audio preview for the given script and settings.
		* @param text - Script read aloud.
		* @param settings - Fish Audio model, voice and delivery settings.
		* @param signal - Cancels the browser's wait for the preview.
		* @returns The ID used by the audio player, preset save and render request.
		*/
		async function previewFish(text, settings, signal) {
			const result = await (await request(fishPreviewPath, signal, {
				text,
				settings
			})).json();
			if (typeof result !== "object" || result === null || !("id" in result) || !isFishPreviewId(result.id)) throw new WorkbenchError("invalidResponse");
			return result.id;
		}
		/**
		* Read the saved Fish Audio settings.
		* @param signal - Cancels the list request.
		* @returns Named presets in display order.
		*/
		async function listFishPresets(signal) {
			return await (await request(fishPresetsPath, signal)).json();
		}
		/**
		* Save the settings attached to a completed preview.
		* @param name - Display name, also used to update an existing preset.
		* @param previewId - ID of the preview used to evaluate these settings.
		* @param signal - Cancels the wait for acknowledgement.
		* @returns The updated preset list.
		*/
		async function saveFishPreset(name, previewId, signal) {
			return await (await request(fishPresetsPath, signal, {
				name,
				previewId
			})).json();
		}
		/**
		* Save a reference recording and transcript with the selected speech provider.
		* @param form - Voice display name, verbatim transcript and audio file.
		* @param provider - Store the clone with Qwen or Fish Audio.
		* @param signal - Cancels the request when the workbench closes.
		* @returns The saved voice as a selectable workbench option.
		*/
		async function createClonedVoice(form, provider, signal) {
			return await (await request(voiceEndpoint(voicePath, provider), signal, form)).json();
		}
		/**
		* Load the saved voice library from Qwen.
		* @param signal - Cancels the request when the dialog closes.
		* @returns Saved clone names and IDs.
		*/
		async function listClonedVoices(signal) {
			return (await request(cloneVoicesPath, signal)).json();
		}
		/**
		* Load the Fish Audio workspace's voices.
		* @param signal - Cancels the request when the workbench closes.
		* @returns Cloud voice identifiers, names and training state.
		*/
		async function listFishVoices(signal) {
			return await (await request(voiceEndpoint(cloneVoicesPath, "fish"), signal)).json();
		}
		/**
		* Rename or delete a clone from the selected library.
		* @param change - Operation and saved clone ID.
		* @param provider - The owner of the clone.
		* @param signal - Cancels the wait for a response when the workbench closes.
		*/
		async function editClonedVoice(change, provider, signal) {
			await request(voiceEndpoint(editVoicePath, provider), signal, change);
		}
		/**
		* Read one renderer job's progress or finished video.
		* @param id - acknowledged job to read.
		* @param signal - cancels the status request.
		* @returns Progress or settled result.
		*/
		async function getJob(id, signal) {
			return (await request("/api/digital-human/status?id=" + id, signal)).json();
		}
		//#endregion
		//#region lib/types/client/FishSpeechControls.js
		/** Edit and audition Fish Audio settings and save them as reusable presets. */
		function asDraft(settings) {
			return {
				model: settings.model,
				emotion: settings.emotion,
				speed: String(settings.speed),
				temperature: String(settings.temperature),
				topP: String(settings.topP)
			};
		}
		function settingsOf(draft, referenceId) {
			const { model, emotion, speed, temperature, topP } = draft;
			const cue = emotion.trim().replace(/^\[([^\[\]]+)\]$/, "$1").trim();
			if (!isFishVoiceSelection(referenceId.trim()) || !cue || /[\[\]\x00-\x1f]/.test(cue) || !speed || !temperature || !topP || !(Number(speed) >= .5 && Number(speed) <= 2) || !(Number(temperature) >= 0 && Number(temperature) <= 1) || !(Number(topP) >= 0 && Number(topP) <= 1)) return null;
			return {
				model,
				referenceId: referenceId.trim(),
				emotion: cue,
				speed: Number(speed),
				temperature: Number(temperature),
				topP: Number(topP)
			};
		}
		function failure(error, fallback) {
			return error instanceof WorkbenchError ? error.code : fallback;
		}
		/**
		* Render controls for one Fish Audio draft and its matching audio preview.
		* @param props - The current script, preview and localized controls.
		* @returns The synthesis controls and local preset editor.
		*/
		function FishSpeechControls({ t, script, disabled, referenceId, voicesRevision, preview, onPreview, onVoice }) {
			const emotionList = (0, react.useId)();
			const operation = (0, react.useRef)(null);
			const [draft, setDraft] = (0, react.useState)({
				model: "s2.1-pro-free",
				emotion: "calm",
				speed: "1",
				temperature: "0.7",
				topP: "0.7"
			});
			const [voices, setVoices] = (0, react.useState)([]);
			const [references, setReferences] = (0, react.useState)([]);
			const [referenceError, setReferenceError] = (0, react.useState)(false);
			const [voiceError, setVoiceError] = (0, react.useState)(false);
			const [voiceAttempt, retryVoices] = (0, react.useState)(0);
			const [presets, setPresets] = (0, react.useState)([]);
			const [name, setName] = (0, react.useState)("");
			const [listError, setListError] = (0, react.useState)(null);
			const [refresh, setRefresh] = (0, react.useState)(0);
			const [error, setError] = (0, react.useState)(null);
			const [notice, setNotice] = (0, react.useState)(null);
			const [busy, setBusy] = (0, react.useState)(null);
			const settings = settingsOf(draft, referenceId);
			const voice = voices.find((entry) => entry.id === referenceId.trim());
			const waitingForVoice = voice !== void 0 && voice.state !== "trained";
			const matching = preview?.text === script ? preview : null;
			const locked = disabled || busy !== null;
			const exists = presets.some((preset) => preset.name === name.trim());
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				listFishPresets(controller.signal).then((list) => {
					if (!controller.signal.aborted) {
						setPresets(list);
						setListError(null);
					}
				}, (cause) => {
					if (!controller.signal.aborted) setListError(failure(cause, "fishPresetsUnavailable"));
				});
				return () => {
					controller.abort();
				};
			}, [refresh]);
			(0, react.useEffect)(() => () => operation.current?.abort(), []);
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				listFishVoices(controller.signal).then((result) => {
					if (!controller.signal.aborted) {
						setVoices(result);
						setVoiceError(false);
					}
				}, () => {
					if (!controller.signal.aborted) setVoiceError(true);
				});
				return () => {
					controller.abort();
				};
			}, [voiceAttempt, voicesRevision]);
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				listClonedVoices(controller.signal).then((result) => {
					if (!controller.signal.aborted) {
						setReferences(result);
						setReferenceError(false);
					}
				}, () => {
					if (!controller.signal.aborted) setReferenceError(true);
				});
				return () => {
					controller.abort();
				};
			}, [voiceAttempt, voicesRevision]);
			function change(next) {
				setDraft(next);
				onPreview(null);
				setError(null);
				setNotice(null);
			}
			async function run(kind) {
				if (operation.current || locked || !settings || kind === "preview" && waitingForVoice) return;
				const controller = new AbortController();
				operation.current = controller;
				setBusy(kind);
				setError(null);
				setNotice(null);
				try {
					if (kind === "preview" && script) {
						onPreview(null);
						const id = await previewFish(script, settings, controller.signal);
						if (!controller.signal.aborted) onPreview({
							id,
							text: script
						});
					}
					if (kind === "save" && matching && name.trim()) {
						const updated = await saveFishPreset(name.trim(), matching.id, controller.signal);
						if (!controller.signal.aborted) {
							setPresets(updated);
							setNotice("fishPresetSaved");
						}
					}
				} catch (cause) {
					if (!controller.signal.aborted) {
						const code = failure(cause, kind === "save" ? "fishPresetSaveUnknown" : "fishUnavailable");
						setError(code);
						if (code === "fishPreviewMissing") onPreview(null);
					}
				} finally {
					operation.current = null;
					if (!controller.signal.aborted) setBusy(null);
				}
			}
			return (0, react_jsx_runtime.jsxs)("div", {
				className: "dsh-avatar-fish",
				children: [
					(0, react_jsx_runtime.jsxs)("label", {
						className: "dsh-avatar-field",
						children: [(0, react_jsx_runtime.jsx)("span", {
							className: "dsh-avatar-label",
							children: t("fishPresets")
						}), (0, react_jsx_runtime.jsxs)("select", {
							value: "",
							disabled: locked || !presets.length,
							onChange: (event) => {
								const preset = presets.find((item) => item.name === event.currentTarget.value);
								if (preset) {
									change(asDraft(preset.settings));
									onVoice(preset.settings.referenceId);
									setName(preset.name);
								}
							},
							children: [(0, react_jsx_runtime.jsx)("option", {
								value: "",
								children: t(presets.length ? "fishChoosePreset" : "fishNoPresets")
							}), presets.map((preset) => (0, react_jsx_runtime.jsx)("option", {
								value: preset.name,
								children: preset.name
							}, preset.name))]
						})]
					}),
					listError && (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-voice-actions",
						children: [(0, react_jsx_runtime.jsx)("p", {
							className: "dsh-avatar-error",
							role: "alert",
							children: t(listError)
						}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							size: "sm",
							variant: "outline",
							onClick: () => {
								setRefresh((count) => count + 1);
							},
							children: t("retry")
						})]
					}),
					(0, react_jsx_runtime.jsxs)("label", {
						className: "dsh-avatar-field",
						children: [(0, react_jsx_runtime.jsx)("span", {
							className: "dsh-avatar-label",
							children: t("fishVoiceSelection")
						}), (0, react_jsx_runtime.jsxs)("select", {
							value: voice?.id ?? (references.some((entry) => "local:" + entry.id === referenceId) ? referenceId : ""),
							disabled: locked,
							onChange: (event) => {
								onVoice(event.currentTarget.value);
								setError(null);
								setNotice(null);
							},
							children: [
								(0, react_jsx_runtime.jsx)("option", {
									value: "",
									children: t("fishChooseOwnedVoice")
								}),
								references.length > 0 && (0, react_jsx_runtime.jsx)("optgroup", {
									label: t("fishLocalReferences"),
									children: references.map((entry) => (0, react_jsx_runtime.jsx)("option", {
										value: "local:" + entry.id,
										children: entry.label
									}, entry.id))
								}),
								voices.length > 0 && (0, react_jsx_runtime.jsx)("optgroup", {
									label: t("fishOwnedVoices"),
									children: voices.map((entry) => (0, react_jsx_runtime.jsx)("option", {
										value: entry.id,
										children: entry.label
									}, entry.id))
								})
							]
						})]
					}),
					!referenceId && (0, react_jsx_runtime.jsx)("small", { children: t("fishMissingReferenceHint") }),
					referenceId.startsWith("local:") && (0, react_jsx_runtime.jsx)("small", { children: t("fishLocalReferenceUseHint") }),
					referenceError && (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-voice-actions",
						children: [(0, react_jsx_runtime.jsx)("p", {
							className: "dsh-avatar-error",
							role: "alert",
							children: t("voiceLibraryFailed")
						}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							size: "sm",
							onClick: () => {
								retryVoices((count) => count + 1);
							},
							children: t("retry")
						})]
					}),
					(voiceError || waitingForVoice) && (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-voice-actions",
						children: [(0, react_jsx_runtime.jsx)("p", {
							role: voiceError ? "alert" : "status",
							className: voiceError ? "dsh-avatar-error" : "dsh-avatar-voice-question",
							children: t(voiceError ? "fishVoiceLibraryFailed" : voice?.state === "failed" ? "fishVoiceFailed" : "fishVoiceProcessing")
						}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							size: "sm",
							disabled: locked,
							onClick: () => {
								retryVoices((count) => count + 1);
							},
							children: t("refreshVoiceLibrary")
						})]
					}),
					(0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-fish-fields",
						children: [!referenceId.startsWith("local:") && (0, react_jsx_runtime.jsxs)("label", {
							className: "dsh-avatar-field",
							children: [(0, react_jsx_runtime.jsx)("span", {
								className: "dsh-avatar-label",
								children: t("fishReferenceId")
							}), (0, react_jsx_runtime.jsx)("input", {
								value: referenceId,
								disabled: locked,
								maxLength: 128,
								spellCheck: false,
								onChange: (event) => {
									onVoice(event.currentTarget.value);
									setError(null);
									setNotice(null);
								}
							})]
						}), (0, react_jsx_runtime.jsxs)("label", {
							className: "dsh-avatar-field",
							children: [
								(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("fishEmotion")
								}),
								(0, react_jsx_runtime.jsx)("input", {
									list: emotionList,
									value: draft.emotion,
									disabled: locked,
									maxLength: 80,
									onChange: (event) => {
										change({
											...draft,
											emotion: event.currentTarget.value
										});
									}
								}),
								(0, react_jsx_runtime.jsxs)("datalist", {
									id: emotionList,
									children: [
										(0, react_jsx_runtime.jsx)("option", {
											value: "calm",
											label: t("fishCalm")
										}),
										(0, react_jsx_runtime.jsx)("option", {
											value: "confident",
											label: t("fishConfident")
										}),
										(0, react_jsx_runtime.jsx)("option", {
											value: "excited",
											label: t("fishExcited")
										})
									]
								})
							]
						})]
					}),
					(0, react_jsx_runtime.jsxs)("details", { children: [(0, react_jsx_runtime.jsx)("summary", { children: t("fishAdvanced") }), (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-fish-fields",
						children: [
							(0, react_jsx_runtime.jsxs)("label", {
								className: "dsh-avatar-field",
								children: [(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("fishModel")
								}), (0, react_jsx_runtime.jsx)("select", {
									value: draft.model,
									disabled: locked,
									onChange: (event) => {
										const model = fishModels.find((value) => value === event.currentTarget.value);
										if (model) change({
											...draft,
											model
										});
									},
									children: fishModels.map((model) => (0, react_jsx_runtime.jsx)("option", {
										value: model,
										children: t(model === "s2.1-pro-free" ? "fishFreeModel" : "fishPaidModel", { model })
									}, model))
								})]
							}),
							(0, react_jsx_runtime.jsxs)("label", {
								className: "dsh-avatar-field",
								children: [(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("fishSpeed")
								}), (0, react_jsx_runtime.jsx)("input", {
									type: "number",
									min: "0.5",
									max: "2",
									step: "any",
									value: draft.speed,
									disabled: locked,
									onChange: (event) => {
										change({
											...draft,
											speed: event.currentTarget.value
										});
									}
								})]
							}),
							(0, react_jsx_runtime.jsxs)("label", {
								className: "dsh-avatar-field",
								children: [(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("fishTemperature")
								}), (0, react_jsx_runtime.jsx)("input", {
									type: "number",
									min: "0",
									max: "1",
									step: "any",
									value: draft.temperature,
									disabled: locked,
									onChange: (event) => {
										change({
											...draft,
											temperature: event.currentTarget.value
										});
									}
								})]
							}),
							(0, react_jsx_runtime.jsxs)("label", {
								className: "dsh-avatar-field",
								children: [(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("fishTopP")
								}), (0, react_jsx_runtime.jsx)("input", {
									type: "number",
									min: "0",
									max: "1",
									step: "any",
									value: draft.topP,
									disabled: locked,
									onChange: (event) => {
										change({
											...draft,
											topP: event.currentTarget.value
										});
									}
								})]
							})
						]
					})] }),
					(0, react_jsx_runtime.jsx)("div", {
						className: "dsh-avatar-voice-actions",
						children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							disabled: locked || !script || !settings || waitingForVoice,
							onClick: () => {
								run("preview");
							},
							children: t(busy === "preview" ? "fishPreviewing" : "fishPreview")
						})
					}),
					matching && (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-voice-preview",
						children: [(0, react_jsx_runtime.jsx)("audio", {
							controls: true,
							preload: "metadata",
							src: "/api/digital-human/fish-audio?id=" + matching.id,
							"aria-label": t("fishListen"),
							onError: () => {
								setError("fishPreviewMissing");
								onPreview(null);
							}
						}, matching.id), (0, react_jsx_runtime.jsxs)("div", {
							className: "dsh-avatar-fish-fields dsh-avatar-fish-save",
							children: [(0, react_jsx_runtime.jsxs)("label", {
								className: "dsh-avatar-field",
								children: [(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("fishPresetName")
								}), (0, react_jsx_runtime.jsx)("input", {
									value: name,
									maxLength: 80,
									disabled: locked,
									onChange: (event) => {
										setName(event.currentTarget.value);
										setNotice(null);
									}
								})]
							}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								type: "button",
								variant: "outline",
								disabled: locked || !name.trim(),
								onClick: () => {
									run("save");
								},
								children: t(busy === "save" ? "changeVoicePending" : exists ? "fishUpdatePreset" : "fishSavePreset")
							})]
						})]
					}),
					error && (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-avatar-voice-actions",
						children: [(0, react_jsx_runtime.jsx)("p", {
							className: "dsh-avatar-error",
							role: "alert",
							children: t(error)
						}), error === "fishPresetSaveUnknown" && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							size: "sm",
							variant: "outline",
							onClick: () => {
								setError(null);
								setRefresh((count) => count + 1);
							},
							children: t("refreshVoiceLibrary")
						})]
					}),
					notice && (0, react_jsx_runtime.jsx)("span", {
						role: "status",
						children: t(notice)
					})
				]
			});
		}
		//#endregion
		//#region lib/types/client/record-voice.js
		/** Capture a local microphone recording in a container accepted by Qwen. */
		/** Capture failures surfaced through the workbench's localized messages. */
		var VoiceRecordingError = class extends Error {
			code;
			/** @param code - Reason recording could not produce a usable audio file. */
			constructor(code) {
				super(code);
				this.code = code;
			}
		};
		const formats = new Map([
			["audio/webm", "webm"],
			["audio/mp4", "m4a"],
			["audio/ogg", "ogg"]
		]);
		const preferredTypes = [
			"audio/webm;codecs=opus",
			"audio/mp4",
			"audio/ogg;codecs=opus"
		];
		/**
		* Acquire a microphone and capture until the caller stops or cancels.
		* @param signal - cancels capture and releases any microphone grant, including a late grant.
		* @param started - receives the stop action once MediaRecorder is running.
		* @returns A bounded audio file, with the microphone released before delivery.
		*/
		async function recordVoice(signal, started) {
			if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new VoiceRecordingError("microphoneUnavailable");
			signal.throwIfAborted();
			let stream;
			try {
				stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			} catch (error) {
				if (error instanceof DOMException) {
					if (error.name === "NotAllowedError" || error.name === "SecurityError") throw new VoiceRecordingError("microphoneDenied");
					if (error.name === "NotFoundError") throw new VoiceRecordingError("microphoneMissing");
				}
				throw error;
			}
			const listeners = new AbortController();
			const tracks = stream.getTracks();
			let recorder;
			try {
				signal.throwIfAborted();
				const mimeType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type));
				const capture = new MediaRecorder(stream, mimeType ? { mimeType } : void 0);
				recorder = capture;
				const options = { signal: listeners.signal };
				return await new Promise((resolve, reject) => {
					const chunks = [];
					let bytes = 0;
					signal.addEventListener("abort", () => reject(signal.reason), options);
					capture.addEventListener("dataavailable", (event) => {
						if (event.data.size === 0) return;
						bytes += event.data.size;
						if (bytes > 20971520) {
							reject(new VoiceRecordingError("voiceAudioTooLarge"));
							return;
						}
						chunks.push(event.data);
					}, options);
					const interrupted = () => reject(new VoiceRecordingError("recordingFailed"));
					for (const track of tracks) track.addEventListener("ended", interrupted, options);
					capture.addEventListener("error", interrupted, options);
					capture.addEventListener("stop", () => {
						if (bytes === 0) {
							reject(new VoiceRecordingError("recordingEmpty"));
							return;
						}
						const type = chunks[0]?.type || capture.mimeType;
						const extension = formats.get(type.split(";")[0] ?? "");
						if (!extension) {
							reject(new VoiceRecordingError("recordingFailed"));
							return;
						}
						resolve(new File(chunks, "reference-recording." + extension, { type }));
					}, options);
					capture.start(1e3);
					started(() => {
						try {
							if (capture.state !== "inactive") capture.stop();
						} catch (error) {
							reject(error);
						}
					});
				});
			} finally {
				listeners.abort();
				try {
					if (recorder && recorder.state !== "inactive") recorder.stop();
				} finally {
					for (const track of tracks) track.stop();
				}
			}
		}
		//#endregion
		//#region lib/types/client/use-reference-url.js
		/** Manage a local preview for a reference selected in the workbench. */
		/**
		* Create a browser-local URL and revoke it when the reference changes or the panel closes.
		* @param file - Reference media, or null for an empty preview.
		* @returns The current preview URL once it is available.
		*/
		function useReferenceUrl(file) {
			const [url, setUrl] = (0, react.useState)(null);
			(0, react.useEffect)(() => {
				if (!file) {
					setUrl(null);
					return;
				}
				const next = URL.createObjectURL(file);
				setUrl(next);
				return () => URL.revokeObjectURL(next);
			}, [file]);
			return url;
		}
		//#endregion
		//#region lib/types/client/VoiceCloneDialog.js
		/** Reference audio and transcript form for Qwen and Fish Audio voice cloning. */
		/**
		* Store a cloned voice with the selected provider and return it to the workbench.
		* @param props - Localized labels, close action and successful selection callback.
		* @returns The recording and upload dialog.
		*/
		function VoiceCloneDialog({ t, provider, onClose, onCreated }) {
			const formId = (0, react.useId)();
			const recordingHint = (0, react.useId)();
			const transcriptHint = (0, react.useId)();
			const chooser = (0, react.useRef)(null);
			const cloneForm = (0, react.useRef)(null);
			const submission = (0, react.useRef)(null);
			const capture = (0, react.useRef)(null);
			const [pending, setPending] = (0, react.useState)(false);
			const [phase, setPhase] = (0, react.useState)("idle");
			const [reference, setReference] = (0, react.useState)(null);
			const [error, setError] = (0, react.useState)(null);
			const [storage, setStorage] = (0, react.useState)("local");
			const preview = useReferenceUrl(reference?.file ?? null);
			const capturing = phase !== "idle";
			const saveUncertain = error === "voiceSaveUnknown";
			(0, react.useEffect)(() => () => {
				submission.current?.abort();
				capture.current?.controller.abort();
			}, []);
			function close() {
				if (submission.current) return;
				capture.current?.controller.abort();
				onClose(saveUncertain);
			}
			function selectAudio(file, selectedSource) {
				if (!file.size || !isVoiceAudioName(file.name)) {
					setError("invalidVoiceAudio");
					return;
				}
				if (file.size > 20971520) {
					setError("voiceAudioTooLarge");
					return;
				}
				setReference({
					file,
					source: selectedSource
				});
				setError(null);
			}
			async function startRecording() {
				if (capture.current || submission.current || saveUncertain) return;
				const next = { controller: new AbortController() };
				capture.current = next;
				setPhase("opening");
				setError(null);
				try {
					const recording = await recordVoice(next.controller.signal, (stop) => {
						next.stop = stop;
						setPhase("recording");
					});
					if (!next.controller.signal.aborted) selectAudio(recording, "microphone");
				} catch (failure) {
					if (!next.controller.signal.aborted) setError(failure instanceof VoiceRecordingError ? failure.code : "recordingFailed");
				} finally {
					capture.current = null;
					if (!next.controller.signal.aborted) setPhase("idle");
				}
			}
			function stopRecording() {
				if (!capture.current?.stop) return;
				setPhase("finishing");
				capture.current.stop();
			}
			async function submit(element, localReference = false) {
				if (capture.current || submission.current || saveUncertain) return;
				const form = new FormData(element);
				const name = form.get("name");
				const transcript = form.get("reference_text");
				if (typeof name !== "string" || !name.trim() || typeof transcript !== "string" || !transcript.trim()) {
					setError("invalidVoiceFields");
					return;
				}
				if (!reference) {
					setError("invalidVoiceAudio");
					return;
				}
				form.set("audio", reference.file);
				const controller = new AbortController();
				submission.current = controller;
				setPending(true);
				setError(null);
				try {
					const voice = await createClonedVoice(form, provider === "fish" && (storage === "local" || localReference) ? "qwen" : provider, controller.signal);
					if (!controller.signal.aborted) onCreated(voice);
				} catch (failure) {
					if (!controller.signal.aborted) setError(failure instanceof WorkbenchError ? failure.code : "voiceSaveUnknown");
				} finally {
					submission.current = null;
					if (!controller.signal.aborted) setPending(false);
				}
			}
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				title: t(provider === "fish" ? "fishCloneVoice" : "cloneVoice"),
				closeLabel: t("closeVoiceDialog"),
				onClose: close,
				footer: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					disabled: pending,
					onClick: close,
					children: t("cancelVoice")
				}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					type: "submit",
					form: formId,
					variant: "primary",
					disabled: capturing || pending || saveUncertain,
					children: t(pending ? "savingVoice" : "useClonedVoice")
				})] }),
				children: (0, react_jsx_runtime.jsxs)("form", {
					ref: cloneForm,
					id: formId,
					className: "dsh-avatar-voice-form",
					onSubmit: (event) => {
						event.preventDefault();
						submit(event.currentTarget);
					},
					children: [
						provider === "fish" && (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsxs)("label", {
							className: "dsh-avatar-field",
							children: [(0, react_jsx_runtime.jsx)("span", {
								className: "dsh-avatar-label",
								children: t("fishVoiceStorage")
							}), (0, react_jsx_runtime.jsxs)("select", {
								value: storage,
								disabled: pending || capturing || saveUncertain,
								onChange: (event) => {
									setStorage(event.currentTarget.value === "cloud" ? "cloud" : "local");
									setError(null);
								},
								children: [(0, react_jsx_runtime.jsx)("option", {
									value: "local",
									children: t("fishLocalStorage")
								}), (0, react_jsx_runtime.jsx)("option", {
									value: "cloud",
									children: t("fishCloudStorage")
								})]
							})]
						}), (0, react_jsx_runtime.jsx)("p", {
							className: "dsh-avatar-voice-question",
							children: t(storage === "local" ? "fishLocalReferenceHint" : "fishCloneUploadHint")
						})] }),
						(0, react_jsx_runtime.jsxs)("label", {
							className: "dsh-avatar-field",
							children: [(0, react_jsx_runtime.jsx)("span", {
								className: "dsh-avatar-label",
								children: t("voiceName")
							}), (0, react_jsx_runtime.jsx)("input", {
								name: "name",
								required: true,
								maxLength: 80,
								disabled: pending,
								"data-modal-autofocus": true
							})]
						}),
						(0, react_jsx_runtime.jsxs)("fieldset", {
							className: "dsh-avatar-voice-audio dsh-avatar-field",
							"aria-describedby": recordingHint,
							children: [
								(0, react_jsx_runtime.jsx)("legend", {
									className: "dsh-avatar-label",
									children: t("voiceRecording")
								}),
								(0, react_jsx_runtime.jsxs)("div", {
									className: "dsh-avatar-voice-actions",
									children: [
										(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "outline",
											disabled: pending || saveUncertain || capturing && phase !== "recording",
											onClick: phase === "recording" ? stopRecording : () => {
												startRecording();
											},
											children: t(phase === "recording" ? "stopVoiceRecording" : reference?.source === "microphone" ? "recordAgain" : "startVoiceRecording")
										}),
										(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "outline",
											disabled: pending || capturing || saveUncertain,
											onClick: () => chooser.current?.click(),
											children: t("chooseVoiceFile")
										}),
										(0, react_jsx_runtime.jsx)("input", {
											ref: chooser,
											type: "file",
											hidden: true,
											"aria-label": t("chooseVoiceFile"),
											accept: voiceAudioExtensions.map((extension) => "." + extension).join(","),
											disabled: pending || capturing || saveUncertain,
											onChange: (event) => {
												const file = event.currentTarget.files?.[0];
												if (file && !capture.current && !submission.current && !saveUncertain) selectAudio(file, "file");
												event.currentTarget.value = "";
											}
										})
									]
								}),
								(0, react_jsx_runtime.jsx)("small", {
									id: recordingHint,
									children: t("voiceRecordingHint")
								}),
								capturing && (0, react_jsx_runtime.jsx)("p", {
									role: "status",
									className: "dsh-avatar-voice-capture",
									children: t(phase === "opening" ? "openingMicrophone" : phase === "recording" ? "voiceRecordingActive" : "finishingVoiceRecording")
								}),
								!capturing && preview && (0, react_jsx_runtime.jsxs)("div", {
									className: "dsh-avatar-voice-preview",
									children: [reference?.source === "file" && (0, react_jsx_runtime.jsx)("span", { children: reference.file.name }), (0, react_jsx_runtime.jsx)("audio", {
										src: preview,
										controls: true,
										preload: "metadata",
										"aria-label": t("referenceAudioPreview")
									}, preview)]
								})
							]
						}),
						(0, react_jsx_runtime.jsxs)("div", {
							className: "dsh-avatar-field",
							children: [
								(0, react_jsx_runtime.jsx)("label", {
									className: "dsh-avatar-label",
									htmlFor: formId + "-transcript",
									children: t("voiceTranscript")
								}),
								(0, react_jsx_runtime.jsx)("textarea", {
									id: formId + "-transcript",
									name: "reference_text",
									required: true,
									maxLength: maxVoiceTranscriptLength,
									"aria-describedby": transcriptHint,
									disabled: pending
								}),
								(0, react_jsx_runtime.jsx)("small", {
									id: transcriptHint,
									children: t("voiceTranscriptHint")
								})
							]
						}),
						error && (0, react_jsx_runtime.jsx)("p", {
							className: "dsh-avatar-error",
							role: "alert",
							children: t(error)
						}),
						provider === "fish" && error === "fishClonePermission" && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							disabled: pending,
							onClick: () => {
								if (cloneForm.current) submit(cloneForm.current, true);
							},
							children: t("fishSaveLocalReference")
						})
					]
				})
			});
		}
		//#endregion
		//#region lib/types/client/VoiceLibraryDialog.js
		/** Management dialog for the selected provider's clone library. */
		/**
		* List saved clones and persist edits to their names or reference recordings.
		* @param props - Localized labels, dialog close and workbench refresh callbacks.
		* @returns The voice library dialog.
		*/
		function VoiceLibraryDialog({ t, provider, onClose, onChanged }) {
			const formId = (0, react.useId)();
			const submission = (0, react.useRef)(null);
			const renameInput = (0, react.useRef)(null);
			const cancel = (0, react.useRef)(null);
			const [voices, setVoices] = (0, react.useState)(null);
			const [attempt, retry] = (0, react.useState)(0);
			const [selection, setSelection] = (0, react.useState)(null);
			const [pending, setPending] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const [storage, setStorage] = (0, react.useState)("local");
			const libraryProvider = provider === "fish" && storage === "cloud" ? "fish" : "qwen";
			const needsRefresh = error === "voiceChangeUnknown" || error === "voiceMissing";
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				(libraryProvider === "fish" ? listFishVoices : listClonedVoices)(controller.signal).then((entries) => {
					if (!controller.signal.aborted) setVoices(entries);
				}, (failure) => {
					if (!controller.signal.aborted) setError(failure instanceof WorkbenchError && failure.code !== "unavailable" ? failure.code : libraryProvider === "fish" ? "fishVoiceLibraryFailed" : "voiceLibraryFailed");
				});
				return () => controller.abort();
			}, [attempt, libraryProvider]);
			(0, react.useEffect)(() => () => submission.current?.abort(), []);
			(0, react.useEffect)(() => {
				if (selection?.kind === "rename") {
					renameInput.current?.focus();
					renameInput.current?.select();
				} else cancel.current?.focus();
			}, [selection]);
			function refresh() {
				setSelection(null);
				setError(null);
				setVoices(null);
				retry((value) => value + 1);
				onChanged();
			}
			function close() {
				if (submission.current) return;
				if (!selection) onClose();
				else if (needsRefresh) refresh();
				else {
					setSelection(null);
					setError(null);
				}
			}
			async function submit(event) {
				event.preventDefault();
				if (!selection || submission.current || needsRefresh) return;
				const { kind, voice } = selection;
				const label = renameInput.current?.value.trim() ?? "";
				if (kind === "rename" && (!label || label.length > 80)) {
					setError("invalidVoiceName");
					return;
				}
				const controller = new AbortController();
				submission.current = controller;
				setPending(true);
				setError(null);
				try {
					await editClonedVoice(kind === "rename" ? {
						kind,
						id: voice.id,
						label
					} : {
						kind,
						id: voice.id
					}, libraryProvider, controller.signal);
					if (!controller.signal.aborted) {
						setVoices((entries) => entries?.flatMap((entry) => {
							if (entry.id !== voice.id) return [entry];
							return kind === "rename" ? [{
								...entry,
								label
							}] : [];
						}) ?? null);
						setSelection(null);
						onChanged(kind === "delete" ? voice : void 0);
					}
				} catch (failure) {
					if (!controller.signal.aborted) setError(failure instanceof WorkbenchError ? failure.code : "voiceChangeUnknown");
				} finally {
					submission.current = null;
					if (!controller.signal.aborted) setPending(false);
				}
			}
			const deleting = selection?.kind === "delete";
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				title: t(selection ? deleting ? "deleteClone" : "renameClone" : provider === "fish" ? "fishManageVoices" : "manageVoices"),
				closeLabel: t("closeVoiceLibrary"),
				onClose: close,
				...deleting && { tone: "warning" },
				footer: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					ref: cancel,
					disabled: pending,
					onClick: close,
					children: t(selection ? "cancelVoice" : "closeLibrary")
				}), needsRefresh || !selection && error ? (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					onClick: refresh,
					children: t("refreshVoiceLibrary")
				}) : selection && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					type: "submit",
					form: formId,
					variant: deleting ? "outline" : "primary",
					disabled: pending,
					children: t(deleting ? pending ? "deleteVoicePending" : "confirmDeleteVoice" : pending ? "changeVoicePending" : "saveVoiceName")
				})] }),
				children: (0, react_jsx_runtime.jsxs)("div", {
					className: "dsh-avatar-voice-form",
					children: [
						provider === "fish" && !selection && (0, react_jsx_runtime.jsxs)("label", {
							className: "dsh-avatar-field",
							children: [(0, react_jsx_runtime.jsx)("span", {
								className: "dsh-avatar-label",
								children: t("fishVoiceStorage")
							}), (0, react_jsx_runtime.jsxs)("select", {
								value: storage,
								disabled: pending,
								onChange: (event) => {
									setStorage(event.currentTarget.value === "cloud" ? "cloud" : "local");
									setVoices(null);
									setError(null);
								},
								children: [(0, react_jsx_runtime.jsx)("option", {
									value: "local",
									children: t("fishLocalStorage")
								}), (0, react_jsx_runtime.jsx)("option", {
									value: "cloud",
									children: t("fishOwnedVoices")
								})]
							})]
						}),
						selection && (0, react_jsx_runtime.jsx)("form", {
							id: formId,
							onSubmit: (event) => {
								submit(event);
							},
							children: deleting ? (0, react_jsx_runtime.jsx)("p", {
								className: "dsh-avatar-voice-question",
								children: t(libraryProvider === "fish" ? "fishDeleteCloneHint" : "deleteCloneHint", { name: selection.voice.label })
							}) : (0, react_jsx_runtime.jsxs)("label", {
								className: "dsh-avatar-field",
								children: [(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("voiceName")
								}), (0, react_jsx_runtime.jsx)("input", {
									ref: renameInput,
									required: true,
									maxLength: 80,
									defaultValue: selection.voice.label,
									disabled: pending || needsRefresh
								})]
							})
						}),
						!selection && !error && (voices?.length ? (0, react_jsx_runtime.jsx)("ul", {
							className: "dsh-avatar-voice-library",
							"aria-label": t("clone"),
							children: voices.map((voice) => (0, react_jsx_runtime.jsxs)("li", {
								"aria-label": voice.label,
								children: [
									(0, react_jsx_runtime.jsx)("span", { children: voice.label }),
									voice.kind === "fishClone" && voice.state !== "trained" && (0, react_jsx_runtime.jsx)("small", { children: t(voice.state === "failed" ? "fishVoiceFailed" : "fishVoiceProcessing") }),
									(0, react_jsx_runtime.jsxs)("div", {
										className: "dsh-avatar-voice-actions",
										children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											variant: "outline",
											size: "sm",
											onClick: () => setSelection({
												kind: "rename",
												voice
											}),
											children: t("renameVoice")
										}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											size: "sm",
											onClick: () => setSelection({
												kind: "delete",
												voice
											}),
											children: t("deleteVoice")
										})]
									})
								]
							}, voice.id))
						}) : (0, react_jsx_runtime.jsx)("p", {
							role: "status",
							className: "dsh-avatar-voice-question",
							children: t(voices ? "emptyCloneLibrary" : "voiceLibraryLoading")
						})),
						error && (0, react_jsx_runtime.jsx)("p", {
							className: "dsh-avatar-error",
							role: "alert",
							children: t(error)
						})
					]
				})
			});
		}
		//#endregion
		//#region lib/types/client/Workbench.js
		/** Local render form, cancellable progress polling and streamed MP4 preview. */
		const storageKey = "dsh.digital-human.last-job";
		const supportedFiles = /\.(png|jpe?g|mp4|mov)$/i;
		const stageCopy = {
			queued: "queued",
			avatar: "avatar",
			voice: "voiceStage",
			lipsync: "lipsync",
			mux: "mux",
			complete: "complete",
			failed: "renderFailed"
		};
		function restoreJob() {
			try {
				const value = window.sessionStorage.getItem(storageKey);
				return isJobId(value) ? value : null;
			} catch (_error) {
				return null;
			}
		}
		function rememberJob(id) {
			try {
				if (id) window.sessionStorage.setItem(storageKey, id);
				else window.sessionStorage.removeItem(storageKey);
			} catch (_error) {}
		}
		function voiceKey(voice) {
			return voice.kind + ":" + voice.id;
		}
		function errorCode(error) {
			return error instanceof WorkbenchError ? error.code : "unavailable";
		}
		/**
		* Render the sidebar's shared user glyph.
		* @param props - Requested icon dimensions.
		* @returns The digital-human navigation glyph.
		*/
		function DigitalHumanIcon({ size }) {
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconUserOutlineRegular, { size });
		}
		/**
		* Render the local full-frame workbench.
		* @param props - Plugin-localized copy.
		* @returns Workbench panel.
		*/
		function Workbench({ t, onCredentialChange }) {
			const heading = (0, react.useId)();
			const source = (0, react.useRef)(null);
			const submission = (0, react.useRef)(null);
			const [setup, setSetup] = (0, react.useState)(null);
			const [setupError, setSetupError] = (0, react.useState)(null);
			const [setupAttempt, retrySetup] = (0, react.useState)(0);
			const [selectedFile, setFile] = (0, react.useState)(null);
			const [exampleFile, setExampleFile] = (0, react.useState)(null);
			const [exampleError, setExampleError] = (0, react.useState)(null);
			const example = setup?.example;
			const exampleName = example?.referenceName;
			const file = selectedFile ?? (exampleFile?.name === exampleName ? exampleFile : null);
			const preview = useReferenceUrl(file);
			const [scriptInput, setScript] = (0, react.useState)();
			const script = scriptInput ?? example?.script ?? "";
			const [voice, setVoice] = (0, react.useState)("");
			const [provider, setProvider] = (0, react.useState)("qwen");
			const [fishVoice, setFishVoice] = (0, react.useState)("");
			const [fishVoicesRevision, refreshFishVoices] = (0, react.useState)(0);
			const [fishPreview, setFishPreview] = (0, react.useState)(null);
			const [voiceDialog, setVoiceDialog] = (0, react.useState)(null);
			const [expression, setExpression] = (0, react.useState)("natural");
			const [formError, setFormError] = (0, react.useState)(null);
			const [jobId, setJobId] = (0, react.useState)(restoreJob);
			const [job, setJob] = (0, react.useState)(null);
			const [jobError, setJobError] = (0, react.useState)(null);
			const [pollAttempt, retryPoll] = (0, react.useState)(0);
			const [submitting, setSubmitting] = (0, react.useState)(false);
			const [failedVideo, setFailedVideo] = (0, react.useState)();
			const [videoSize, setVideoSize] = (0, react.useState)();
			(0, react.useEffect)(() => onCredentialChange(() => {
				retrySetup((attempt) => attempt + 1);
				refreshFishVoices((revision) => revision + 1);
			}), [onCredentialChange]);
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				loadSetup(controller.signal).then((next) => {
					if (controller.signal.aborted) return;
					setSetup(next);
					setSetupError(null);
					setVoice((existing) => {
						if (next.voices.some((entry) => voiceKey(entry) === existing)) return existing;
						const fallback = next.voices.find((entry) => entry.kind === "builtin" && entry.id === next.example?.voiceId) ?? next.voices[0];
						return fallback ? voiceKey(fallback) : "";
					});
					if (!next.expressive) setExpression("natural");
					if (!next.fish) setFishPreview(null);
				}, (error) => {
					if (!controller.signal.aborted) setSetupError(errorCode(error));
				});
				return () => controller.abort();
			}, [setupAttempt]);
			(0, react.useEffect)(() => {
				if (!exampleName) return;
				const controller = new AbortController();
				loadExampleReference(exampleName, controller.signal).then((file) => {
					if (!controller.signal.aborted) {
						setExampleFile(file);
						setExampleError(null);
					}
				}, (error) => {
					if (!controller.signal.aborted) setExampleError(errorCode(error));
				});
				return () => controller.abort();
			}, [exampleName]);
			(0, react.useEffect)(() => () => submission.current?.abort(), []);
			(0, react.useEffect)(() => {
				if (!jobId) return;
				const controller = new AbortController();
				let timer;
				async function poll(id) {
					try {
						const current = await getJob(id, controller.signal);
						if (controller.signal.aborted) return;
						setJob(current);
						if (current.status === "queued" || current.status === "running") timer = window.setTimeout(() => {
							poll(id);
						}, 1e3);
					} catch (error) {
						if (controller.signal.aborted) return;
						const code = errorCode(error);
						setJobError(code);
						if (code === "missingJob") {
							rememberJob(null);
							setJobId(null);
							setJob(null);
						}
					}
				}
				poll(jobId);
				return () => {
					controller.abort();
					if (timer !== void 0) window.clearTimeout(timer);
				};
			}, [jobId, pollAttempt]);
			const selectedVoice = setup?.voices.find((entry) => voiceKey(entry) === voice);
			const rendererReady = setup?.direct === true && setupError === null;
			const ready = rendererReady && (provider === "fish" || selectedVoice !== void 0);
			const speech = provider === "fish" ? setup?.fish && fishPreview?.text === script.trim() ? fishPreview.id : void 0 : selectedVoice;
			const loading = setup === null && setupError === null;
			const active = submitting || jobId !== null && (job === null || job.status === "queued" || job.status === "running");
			const videoResult = job?.status === "complete" && jobId ? {
				id: jobId,
				filename: job.filename
			} : !active && !jobId && example ? {
				id: example.jobId,
				filename: "digital-human-example.mp4"
			} : void 0;
			const video = videoResult && "/api/digital-human/video?id=" + videoResult.id;
			const previewError = video !== void 0 && failedVideo === video;
			const visibleFormError = formError ?? (!selectedFile && exampleName ? exampleError : null);
			const videoStyle = { "--dsh-avatar-video-ratio": videoSize && videoSize.source === video ? videoSize.ratio : 16 / 9 };
			const readiness = setupError ?? (loading ? "loading" : !rendererReady ? "notReady" : !ready ? "noVoices" : "ready");
			function chooseFishVoice(id) {
				setFishVoice(id);
				setFishPreview(null);
				setFormError(null);
			}
			function refreshVoices(removed) {
				if (provider === "fish") {
					if (removed && (removed.id === fishVoice.trim() || "local:" + removed.id === fishVoice.trim())) chooseFishVoice("");
					refreshFishVoices((revision) => revision + 1);
				} else retrySetup((value) => value + 1);
			}
			function selectClonedVoice(created) {
				setVoiceDialog(null);
				if (provider === "fish") {
					chooseFishVoice(created.kind === "fishClone" ? created.id : "local:" + created.id);
					if (created.kind === "clone") setSetup((previous) => previous && {
						...previous,
						voices: [created, ...previous.voices.filter((entry) => voiceKey(entry) !== voiceKey(created))]
					});
					refreshFishVoices((revision) => revision + 1);
					return;
				}
				if (created.kind !== "clone") return;
				setSetup((previous) => previous && {
					...previous,
					voices: [created, ...previous.voices.filter((item) => voiceKey(item) !== voiceKey(created))]
				});
				setVoice(voiceKey(created));
				setProvider("qwen");
				setFishPreview(null);
				if (!setup || setupError) retrySetup((value) => value + 1);
			}
			function chooseFile(next) {
				setFormError(null);
				if (!next) return;
				if (!supportedFiles.test(next.name) || next.size === 0) {
					setFormError("invalidMedia");
					return;
				}
				if (setup && next.size > setup.maxUploadBytes) {
					setFormError("uploadTooLarge");
					return;
				}
				setFile(next);
			}
			async function submit(event) {
				event.preventDefault();
				if (active || submission.current || !ready || !file || !script.trim() || !speech) return;
				if (file.size > setup.maxUploadBytes) {
					setFormError("uploadTooLarge");
					return;
				}
				const controller = new AbortController();
				submission.current = controller;
				setSubmitting(true);
				setFormError(null);
				try {
					const id = await submitJob(script.trim(), speech, expression, file, controller.signal);
					if (controller.signal.aborted) return;
					rememberJob(id);
					setJob(null);
					setJobError(null);
					setFailedVideo(void 0);
					setJobId(id);
				} catch (error) {
					if (!controller.signal.aborted) {
						const code = errorCode(error);
						setFormError(code);
						if (code === "fishPreviewMissing" || code === "fishPreviewStale") setFishPreview(null);
					}
				} finally {
					submission.current = null;
					if (!controller.signal.aborted) setSubmitting(false);
				}
			}
			if (setup?.initializeCommand) return (0, react_jsx_runtime.jsx)("div", {
				className: "dsh-avatar-panel",
				children: (0, react_jsx_runtime.jsxs)("div", {
					className: "dsh-avatar-layout",
					children: [(0, react_jsx_runtime.jsx)("header", {
						className: "dsh-avatar-heading",
						children: (0, react_jsx_runtime.jsx)("h1", { children: t("title") })
					}), (0, react_jsx_runtime.jsxs)("section", {
						className: "dsh-avatar-card dsh-avatar-initialize",
						"aria-labelledby": heading,
						children: [
							(0, react_jsx_runtime.jsx)("h2", {
								id: heading,
								children: t("initializeTitle")
							}),
							(0, react_jsx_runtime.jsx)("p", { children: t("initializeHint") }),
							(0, react_jsx_runtime.jsxs)("label", {
								className: "dsh-avatar-field",
								children: [(0, react_jsx_runtime.jsx)("span", {
									className: "dsh-avatar-label",
									children: t("initializeCommand")
								}), (0, react_jsx_runtime.jsx)("textarea", {
									readOnly: true,
									value: setup.initializeCommand,
									rows: 3,
									spellCheck: false,
									onFocus: (event) => event.currentTarget.select()
								})]
							}),
							(0, react_jsx_runtime.jsx)("p", { children: t("initializeFinish") })
						]
					})]
				})
			});
			return (0, react_jsx_runtime.jsx)("div", {
				className: "dsh-avatar-panel",
				children: (0, react_jsx_runtime.jsxs)("div", {
					className: "dsh-avatar-layout",
					children: [
						(0, react_jsx_runtime.jsxs)("header", {
							className: "dsh-avatar-heading",
							children: [(0, react_jsx_runtime.jsx)("h1", { children: t("title") }), (0, react_jsx_runtime.jsxs)("div", {
								className: "dsh-avatar-readiness",
								children: [
									(0, react_jsx_runtime.jsx)("span", {
										role: "status",
										"data-ready": ready,
										children: t(readiness)
									}),
									!ready && !loading && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										size: "sm",
										variant: "outline",
										onClick: () => {
											setSetup(null);
											setSetupError(null);
											retrySetup((value) => value + 1);
										},
										children: t("retry")
									}),
									(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "outline",
										"aria-haspopup": "dialog",
										disabled: provider === "fish" && !setup?.fish,
										onClick: () => {
											setVoiceDialog("manage");
										},
										children: t(provider === "fish" ? "fishManageVoices" : "manageVoices")
									}),
									(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "outline",
										icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlusOutlineRegular, { size: 16 }),
										"aria-haspopup": "dialog",
										disabled: provider === "fish" && !setup?.fish,
										onClick: () => {
											setVoiceDialog("create");
										},
										children: t(provider === "fish" ? "fishCloneVoice" : "cloneVoice")
									})
								]
							})]
						}),
						(0, react_jsx_runtime.jsxs)("div", {
							className: "dsh-avatar-grid",
							children: [(0, react_jsx_runtime.jsxs)("form", {
								className: "dsh-avatar-card dsh-avatar-form",
								onSubmit: (event) => {
									submit(event);
								},
								children: [
									(0, react_jsx_runtime.jsxs)("div", {
										className: "dsh-avatar-field",
										children: [(0, react_jsx_runtime.jsx)("span", {
											className: "dsh-avatar-label",
											children: t("source")
										}), (0, react_jsx_runtime.jsxs)("div", {
											className: "dsh-avatar-source",
											children: [
												preview && file ? /\.(png|jpe?g)$/i.test(file.name) ? (0, react_jsx_runtime.jsx)("img", {
													src: preview,
													alt: file.name
												}) : (0, react_jsx_runtime.jsx)("video", {
													src: preview,
													muted: true,
													playsInline: true,
													preload: "metadata",
													"aria-label": file.name
												}) : (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconUserOutlineRegular, { size: 24 }),
												(0, react_jsx_runtime.jsxs)("div", { children: [(0, react_jsx_runtime.jsx)("p", { children: file?.name ?? t("sourceEmpty") }), (0, react_jsx_runtime.jsx)("small", { children: t("sourceHint") })] }),
												(0, react_jsx_runtime.jsx)("input", {
													ref: source,
													type: "file",
													hidden: true,
													accept: ".png,.jpg,.jpeg,.mp4,.mov",
													"aria-label": t("source"),
													onChange: (event) => {
														chooseFile(event.currentTarget.files?.[0]);
														event.currentTarget.value = "";
													}
												}),
												(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
													variant: "outline",
													size: "sm",
													disabled: active,
													onClick: () => source.current?.click(),
													children: t("choose")
												})
											]
										})]
									}),
									(0, react_jsx_runtime.jsxs)("label", {
										className: "dsh-avatar-field",
										children: [(0, react_jsx_runtime.jsxs)("span", {
											className: "dsh-avatar-label",
											children: [
												t("script"),
												" ",
												(0, react_jsx_runtime.jsxs)("small", { children: [
													script.length,
													" / ",
													maxScriptLength
												] })
											]
										}), (0, react_jsx_runtime.jsx)("textarea", {
											value: script,
											maxLength: maxScriptLength,
											placeholder: t("placeholder"),
											onChange: (event) => setScript(event.currentTarget.value),
											disabled: active
										})]
									}),
									(0, react_jsx_runtime.jsxs)("div", {
										className: "dsh-avatar-options",
										children: [(0, react_jsx_runtime.jsxs)("label", {
											className: "dsh-avatar-field",
											children: [(0, react_jsx_runtime.jsx)("span", {
												className: "dsh-avatar-label",
												children: t("voiceProvider")
											}), (0, react_jsx_runtime.jsxs)("select", {
												value: provider,
												disabled: active || !rendererReady,
												onChange: (event) => {
													setProvider(event.currentTarget.value === "fish" ? "fish" : "qwen");
													setFishPreview(null);
													setFormError(null);
												},
												children: [(0, react_jsx_runtime.jsx)("option", {
													value: "qwen",
													children: t("qwenProvider")
												}), (0, react_jsx_runtime.jsx)("option", {
													value: "fish",
													children: t("fishProvider")
												})]
											})]
										}), (0, react_jsx_runtime.jsxs)("label", {
											className: "dsh-avatar-field",
											children: [(0, react_jsx_runtime.jsx)("span", {
												className: "dsh-avatar-label",
												children: t("expression")
											}), (0, react_jsx_runtime.jsxs)("select", {
												value: expression,
												disabled: active || !rendererReady,
												onChange: (event) => {
													setExpression(event.currentTarget.value === "expressive" ? "expressive" : "natural");
												},
												children: [(0, react_jsx_runtime.jsx)("option", {
													value: "natural",
													children: t("natural")
												}), (0, react_jsx_runtime.jsx)("option", {
													value: "expressive",
													disabled: !setup?.expressive,
													children: t("expressive")
												})]
											})]
										})]
									}),
									provider === "qwen" ? (0, react_jsx_runtime.jsxs)("label", {
										className: "dsh-avatar-field",
										children: [(0, react_jsx_runtime.jsx)("span", {
											className: "dsh-avatar-label",
											children: t("voice")
										}), (0, react_jsx_runtime.jsx)("select", {
											value: voice,
											disabled: active || !ready,
											onChange: (event) => setVoice(event.currentTarget.value),
											children: ["builtin", "clone"].map((kind) => {
												const voices = setup?.voices.filter((entry) => entry.kind === kind) ?? [];
												return voices.length > 0 && (0, react_jsx_runtime.jsx)("optgroup", {
													label: t(kind),
													children: voices.map((entry) => (0, react_jsx_runtime.jsx)("option", {
														value: voiceKey(entry),
														children: entry.label
													}, voiceKey(entry)))
												}, kind);
											})
										})]
									}) : setup?.fish ? (0, react_jsx_runtime.jsx)(FishSpeechControls, {
										t,
										script: script.trim(),
										preview: fishPreview,
										referenceId: fishVoice,
										voicesRevision: fishVoicesRevision,
										onVoice: chooseFishVoice,
										disabled: active || !rendererReady,
										onPreview: (next) => {
											setFishPreview(next);
											setFormError(null);
										}
									}) : (0, react_jsx_runtime.jsx)("p", {
										className: "dsh-avatar-error",
										role: "status",
										children: t("fishNotConfigured")
									}),
									visibleFormError && (0, react_jsx_runtime.jsx)("p", {
										className: "dsh-avatar-error",
										role: "alert",
										children: t(visibleFormError)
									}),
									(0, react_jsx_runtime.jsx)("div", {
										className: "dsh-avatar-actions",
										children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											type: "submit",
											variant: "primary",
											disabled: active || !ready || !file || !script.trim() || !speech,
											children: t(submitting ? "starting" : provider === "fish" ? "generateWithFishPreview" : "generate")
										})
									})
								]
							}), (0, react_jsx_runtime.jsxs)("section", {
								className: "dsh-avatar-card dsh-avatar-result",
								"aria-labelledby": heading,
								children: [
									(0, react_jsx_runtime.jsx)("h2", {
										id: heading,
										children: t("output")
									}),
									(0, react_jsx_runtime.jsx)("div", {
										className: "dsh-avatar-screen",
										children: video && !previewError ? (0, react_jsx_runtime.jsx)("video", {
											src: video,
											controls: true,
											playsInline: true,
											preload: "metadata",
											"aria-label": t("output"),
											style: videoStyle,
											onLoadedMetadata: (event) => {
												const element = event.currentTarget;
												if (!element.videoWidth || !element.videoHeight) {
													setFailedVideo(video);
													return;
												}
												setVideoSize({
													source: video,
													ratio: element.videoWidth / element.videoHeight
												});
											},
											onError: () => setFailedVideo(video)
										}, video) : (0, react_jsx_runtime.jsxs)("div", { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlayOutlineRegular, { size: 24 }), (0, react_jsx_runtime.jsx)("p", { children: t(previewError ? "previewFailed" : active ? stageCopy[job?.stage ?? "queued"] : "outputEmpty") })] })
									}),
									active && !jobError && (0, react_jsx_runtime.jsx)("progress", {
										"aria-label": t(stageCopy[job?.stage ?? "queued"]),
										max: 100,
										value: job?.status === "running" ? job.progress : void 0
									}),
									job?.status === "failed" && (0, react_jsx_runtime.jsx)("p", {
										className: "dsh-avatar-error",
										role: "alert",
										children: t("renderFailed")
									}),
									jobError && (0, react_jsx_runtime.jsxs)("div", {
										className: "dsh-avatar-readiness",
										children: [(0, react_jsx_runtime.jsx)("p", {
											className: "dsh-avatar-error",
											role: "alert",
											children: t(jobError)
										}), jobId && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
											size: "sm",
											variant: "outline",
											onClick: () => {
												setJobError(null);
												retryPoll((value) => value + 1);
											},
											children: t("retry")
										})]
									}),
									video && videoResult && (0, react_jsx_runtime.jsx)("div", {
										className: "dsh-avatar-actions",
										children: (0, react_jsx_runtime.jsxs)("a", {
											className: "dsh-avatar-download",
											href: video,
											download: videoResult.filename,
											children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconDownloadOutlineRegular, { size: 16 }), t("download")]
										})
									})
								]
							})]
						}),
						voiceDialog === "create" && (0, react_jsx_runtime.jsx)(VoiceCloneDialog, {
							t,
							provider,
							onCreated: selectClonedVoice,
							onClose: (refresh) => {
								setVoiceDialog(null);
								if (refresh) refreshVoices();
							}
						}),
						voiceDialog === "manage" && (0, react_jsx_runtime.jsx)(VoiceLibraryDialog, {
							t,
							provider,
							onClose: () => setVoiceDialog(null),
							onChanged: refreshVoices
						})
					]
				})
			});
		}
		//#endregion
		//#region lib/types/client/index.js
		/** Client services owning the localized navigation and main content. */
		const inject = [
			"slots",
			"locale",
			"remote",
			"remote.credentials"
		];
		/**
		* Register both contributions for this plugin activation.
		* @param ctx - Client context owning the registrations.
		*/
		function apply(ctx) {
			const panel = ns;
			ctx.effect(() => ctx.locale.register(ns, dictionaries), "digital-human: dictionaries");
			ctx.effect(() => {
				const stylesheet = document.createElement("style");
				stylesheet.textContent = workbench_css_default;
				document.head.append(stylesheet);
				return () => {
					stylesheet.remove();
				};
			}, "digital-human: workbench styles");
			const t = ctx.locale.bind(ns);
			const onCredentialChange = (listener) => ctx.remote.$on("credentials/reference-updated", (ref) => {
				if (ref === "FISH_AUDIO_API_KEY") listener();
			});
			const credentials = {
				async read() {
					const result = await ctx.remote.credentials.describe([fishCredentialRef]);
					const status = result.ok ? result.value[fishCredentialRef] : void 0;
					if (status === void 0) throw new Error("Fish Audio credential status unavailable");
					return status;
				},
				async write(key) {
					if (!(key === null ? await ctx.remote.credentials.unset("FISH_AUDIO_API_KEY") : await ctx.remote.credentials.set("FISH_AUDIO_API_KEY", key)).ok) throw new Error("Fish Audio credential change failed");
				}
			};
			ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register({
				name: "main",
				key: panel,
				locale: ns,
				inject: () => ({ onCredentialChange })
			}, Workbench)), "digital-human: main panel");
			ctx.effect(() => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
				name: "sidebar.panellist",
				id: panel,
				order: 30,
				locale: ns,
				label: () => t("title")
			}, DigitalHumanIcon)), "digital-human: navigation");
			ctx.effect(() => ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: ns,
				order: 62,
				label: () => t("title"),
				locale: ns,
				inject: () => ({ credentials })
			}, FishSettings)), "digital-human: settings");
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

