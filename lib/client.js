window.__ModuleLoader__.load({
	id: "dsh-plugin-image-wallpaper",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");

		// ---- color helpers ----
		function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v) }
		const WHITE = { r: 255, g: 255, b: 255 };
		const BLACK = { r: 0, g: 0, b: 0 };
		function mix(a, b, t) {
			return { r: clamp(a.r + (b.r - a.r) * t), g: clamp(a.g + (b.g - a.g) * t), b: clamp(a.b + (b.b - a.b) * t) };
		}
		function luminance(c) { return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255 }
		function saturate(c, f) {
			const max = Math.max(c.r, c.g, c.b);
			const min = Math.min(c.r, c.g, c.b);
			const delta = max - min;
			if (delta === 0) return { r: c.r, g: c.g, b: c.b };
			const newDelta = Math.min(delta * f, 255);
			const mid = (max + min) / 2;
			const scale = newDelta / delta;
			return { r: clamp(mid + (c.r - mid) * scale), g: clamp(mid + (c.g - mid) * scale), b: clamp(mid + (c.b - mid) * scale) };
		}
		function toCss(c, alpha) {
			return alpha === undefined ? "rgb(" + c.r + ", " + c.g + ", " + c.b + ")" : "rgba(" + c.r + ", " + c.g + ", " + c.b + ", " + alpha + ")";
		}

		// Resolve ANY CSS color (hex / rgb / oklch / var chain) to rgb via a 1x1 canvas.
		function cssToRgb(cssColor) {
			try {
				const canvas = document.createElement("canvas");
				canvas.width = 1;
				canvas.height = 1;
				const c2d = canvas.getContext("2d");
				if (!c2d) return null;
				c2d.clearRect(0, 0, 1, 1);
				c2d.fillStyle = "#000000";
				c2d.fillRect(0, 0, 1, 1);
				c2d.fillStyle = String(cssColor || "");
				c2d.fillRect(0, 0, 1, 1);
				const d = c2d.getImageData(0, 0, 1, 1).data;
				return { r: d[0], g: d[1], b: d[2] };
			} catch (e) {
				return null;
			}
		}

		// Text color that contrasts with the CURRENT brand token, re-read every render
		// so it stays correct before upload, after upload, and after reset (the default
		// theme's brand and label tokens are the SAME color, so a static pair would
		// render invisible text on the primary button).
		function currentBrandFg() {
			let rgb = null;
			try {
				rgb = cssToRgb(getComputedStyle(document.body).getPropertyValue("--dsw-alias-brand-primary"));
			} catch (e) { /* fall through */ }
			if (!rgb) return "#ffffff";
			return luminance(rgb) > 0.55 ? "#1b1b20" : "#ffffff";
		}

		// ---- image analysis ----
		function analyzeCanvas(c2d, w, h) {
			const data = c2d.getImageData(0, 0, w, h).data;
			let rSum = 0, gSum = 0, bSum = 0, count = 0;
			const buckets = new Map();
			for (let i = 0; i < data.length; i += 4) {
				const a = data[i + 3];
				if (a < 125) continue;
				const r = data[i], g = data[i + 1], b = data[i + 2];
				rSum += r; gSum += g; bSum += b; count += 1;
				const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
				buckets.set(key, (buckets.get(key) || 0) + 1);
			}
			if (count === 0) return null;
			let bestKey = 0, bestCount = 0;
			buckets.forEach((c, k) => { if (c > bestCount) { bestCount = c; bestKey = k; } });
			return {
				average: { r: Math.round(rSum / count), g: Math.round(gSum / count), b: Math.round(bSum / count) },
				brand: { r: ((bestKey >> 8) & 15) * 16 + 8, g: ((bestKey >> 4) & 15) * 16 + 8, b: (bestKey & 15) * 16 + 8 },
			};
		}

		function prepareWallpaper(dataUrl, format) {
			return new Promise((resolve, reject) => {
				const img = new Image();
				img.onload = () => {
					try {
						const MAX = 1600;
						const nw = img.naturalWidth || 1;
						const nh = img.naturalHeight || 1;
						const scale = Math.min(1, MAX / Math.max(nw, nh));
						const w = Math.max(1, Math.round(nw * scale));
						const h = Math.max(1, Math.round(nh * scale));
						const canvas = document.createElement("canvas");
						canvas.width = w;
						canvas.height = h;
						const c2d = canvas.getContext("2d");
						if (!c2d) { reject(new Error("浏览器不支持 Canvas")); return; }
						c2d.drawImage(img, 0, 0, w, h);
						const palette = analyzeCanvas(c2d, w, h);
						if (!palette) { reject(new Error("图片没有可见像素")); return; }
						const url = format === "jpeg"
							? canvas.toDataURL("image/jpeg", 0.85)
							: canvas.toDataURL("image/png");
						resolve({ url: url, average: palette.average, brand: palette.brand });
					} catch (err) { reject(err); }
				};
				img.onerror = () => reject(new Error("图片加载失败"));
				img.src = dataUrl;
			});
		}

		// ---- theme tokens: surfaces/text adapt to image brightness AND scrim ----
		function buildTokens(average, brand, scrim) {
			const effLum = luminance(average) * (1 - Math.max(0, Math.min(0.8, scrim)));
			const darkImage = effLum <= 0.55;
			const text = darkImage ? { r: 240, g: 240, b: 245 } : { r: 24, g: 24, b: 30 };
			const accent = saturate(brand, 1.35);
			const s = darkImage
				? {
					layer1: ["rgba(16, 18, 24, 0.78)", "rgba(12, 14, 19, 0.82)"],
					layer2: ["rgba(22, 24, 31, 0.86)", "rgba(17, 19, 25, 0.9)"],
					overlay: ["rgba(20, 22, 28, 0.94)", "rgba(15, 17, 22, 0.96)"],
					sidebar: ["rgba(14, 16, 21, 0.6)", "rgba(10, 12, 16, 0.65)"],
					border1: ["rgba(255, 255, 255, 0.1)", "rgba(255, 255, 255, 0.14)"],
					border2: ["rgba(255, 255, 255, 0.18)", "rgba(255, 255, 255, 0.22)"],
				}
				: {
					layer1: ["rgba(255, 255, 255, 0.78)", "rgba(255, 255, 255, 0.66)"],
					layer2: ["rgba(255, 255, 255, 0.86)", "rgba(255, 255, 255, 0.75)"],
					overlay: ["rgba(252, 252, 254, 0.95)", "rgba(248, 248, 251, 0.9)"],
					sidebar: ["rgba(255, 255, 255, 0.62)", "rgba(255, 255, 255, 0.52)"],
					border1: ["rgba(15, 15, 25, 0.1)", "rgba(15, 15, 25, 0.14)"],
					border2: ["rgba(15, 15, 25, 0.16)", "rgba(15, 15, 25, 0.2)"],
				};
			return {
				"--dsw-alias-bg-base": { light: "rgba(0, 0, 0, 0)", dark: "rgba(0, 0, 0, 0)" },
				"--dsw-alias-bg-layer-1": { light: s.layer1[0], dark: s.layer1[1] },
				"--dsw-alias-bg-layer-2": { light: s.layer2[0], dark: s.layer2[1] },
				"--dsw-alias-bg-overlay": { light: s.overlay[0], dark: s.overlay[1] },
				"--dsw-alias-border-l1": { light: s.border1[0], dark: s.border1[1] },
				"--dsw-alias-border-l2": { light: s.border2[0], dark: s.border2[1] },
				"--dsw-alias-brand-primary": { light: toCss(accent), dark: toCss(mix(accent, WHITE, 0.15)) },
				"--dsw-alias-label-primary": { light: toCss(text), dark: toCss(text) },
				"--dsw-alias-label-secondary": { light: toCss(text, 0.72), dark: toCss(text, 0.72) },
				"--dsw-specific-sidebar-fill": { light: s.sidebar[0], dark: s.sidebar[1] },
			};
		}

		function applyTokens(theme, tokens) {
			try { return theme.overrideTokens("dsh-plugin-image-wallpaper", tokens); } catch (e) { return null; }
		}

		// ---- wallpaper CSS ----
		function buildWallpaperCss(wp) {
			const avg = wp.average;
			const scrim = Math.max(0, Math.min(0.8, wp.scrim));
			const opacity = Math.max(0, Math.min(1, wp.opacity));
			const blur = Math.max(0, Math.min(40, wp.blur));
			const fade = (1 - opacity).toFixed(3);
			const sc = scrim.toFixed(3);
			return "body { background-color: rgb(" + avg.r + ", " + avg.g + ", " + avg.b + ") !important; "
				+ "background-image: linear-gradient(rgba(" + avg.r + ", " + avg.g + ", " + avg.b + ", " + fade + "), rgba(" + avg.r + ", " + avg.g + ", " + avg.b + ", " + fade + ")), url(\"" + wp.url + "\") !important; "
				+ "background-size: cover, cover !important; background-position: center, center !important; "
				+ "background-repeat: no-repeat, no-repeat !important; background-attachment: fixed, fixed !important; } "
				+ "body::before { content: \"\"; position: fixed; inset: 0; z-index: -1; pointer-events: none; "
				+ "background: rgba(0, 0, 0, " + sc + "); "
				+ "backdrop-filter: blur(" + blur + "px); -webkit-backdrop-filter: blur(" + blur + "px); }";
		}

		function createStyleTag(css) {
			const tag = document.createElement("style");
			tag.setAttribute("data-dsh-image-wallpaper", "true");
			tag.textContent = css;
			document.head.append(tag);
			return tag;
		}

		function refreshWallpaperCss(wp) {
			if (!wp) return;
			if (wp.cssTag) { try { wp.cssTag.remove(); } catch (e) { /* already removed */ } }
			wp.cssTag = null;
			try { wp.cssTag = createStyleTag(buildWallpaperCss(wp)); } catch (e) { /* keep going */ }
		}

		function disposeWallpaper(wp) {
			if (!wp) return;
			if (wp.cssTag) { try { wp.cssTag.remove(); } catch (e) { /* already removed */ } }
			if (wp.themeDispose) { try { wp.themeDispose(); } catch (e) { /* already removed */ } }
			wp.cssTag = null;
			wp.themeDispose = null;
		}

		function applyWallpaper(theme, palette) {
			const wp = {
				url: palette.url,
				average: palette.average,
				brand: palette.brand,
				scrim: 0.3,
				opacity: 1,
				blur: 0,
				cssTag: null,
				themeDispose: null,
			};
			wp.themeDispose = applyTokens(theme, buildTokens(wp.average, wp.brand, wp.scrim));
			refreshWallpaperCss(wp);
			if (!wp.cssTag && !wp.themeDispose) return null;
			return wp;
		}

		// ---- persistence: the wallpaper survives web-host restarts ----
		const STORAGE_KEY = "dsh-plugin-image-wallpaper:v1";

		function loadSavedWallpaper() {
			try {
				const raw = localStorage.getItem(STORAGE_KEY);
				if (!raw) return null;
				const s = JSON.parse(raw);
				if (typeof s !== "object" || s === null) return null;
				if (typeof s.url !== "string" || !/^data:image\//.test(s.url)) return null;
				if (typeof s.average !== "object" || s.average === null
					|| typeof s.average.r !== "number" || typeof s.average.g !== "number" || typeof s.average.b !== "number") return null;
				if (typeof s.brand !== "object" || s.brand === null
					|| typeof s.brand.r !== "number" || typeof s.brand.g !== "number" || typeof s.brand.b !== "number") return null;
				const scrim = typeof s.scrim === "number" && isFinite(s.scrim) ? Math.max(0, Math.min(0.8, s.scrim)) : 0.3;
				const opacity = typeof s.opacity === "number" && isFinite(s.opacity) ? Math.max(0, Math.min(1, s.opacity)) : 1;
				const blur = typeof s.blur === "number" && isFinite(s.blur) ? Math.max(0, Math.min(40, s.blur)) : 0;
				return { url: s.url, average: s.average, brand: s.brand, scrim: scrim, opacity: opacity, blur: blur };
			} catch (e) {
				return null;
			}
		}

		function clearSavedWallpaper() {
			try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
		}

		// Re-encode a data URL to JPEG (quota fallback for large PNG wallpapers).
		function reencodeJpeg(url) {
			return new Promise((resolve) => {
				const img = new Image();
				img.onload = () => {
					try {
						const canvas = document.createElement("canvas");
						canvas.width = img.naturalWidth;
						canvas.height = img.naturalHeight;
						const c2d = canvas.getContext("2d");
						if (!c2d) { resolve(null); return; }
						c2d.drawImage(img, 0, 0);
						resolve(canvas.toDataURL("image/jpeg", 0.8));
					} catch (e) { resolve(null); }
				};
				img.onerror = () => resolve(null);
				img.src = url;
			});
		}

		function saveWallpaper(wp) {
			const build = (url) => JSON.stringify({
				url: url,
				average: wp.average,
				brand: wp.brand,
				scrim: wp.scrim,
				opacity: wp.opacity,
				blur: wp.blur,
			});
			const persist = (payload) => {
				try { localStorage.setItem(STORAGE_KEY, payload); return true; }
				catch (e) { return false; }
			};
			if (persist(build(wp.url))) return;
			// Quota hit (usually a large PNG): re-encode to JPEG once and retry.
			reencodeJpeg(wp.url).then((jpegUrl) => {
				if (!jpegUrl) return;
				persist(build(jpegUrl));
			});
		}

		// ---- settings page css ----
		const PAGE_CSS = ".dyn-theme-page { display: flex; flex-direction: column; gap: 14px; max-width: 460px; padding: 2px 0 8px; } "
			+ ".dyn-theme-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; } "
			+ ".dyn-theme-preview { width: 168px; height: 104px; border-radius: 10px; background-size: cover; background-position: center; border: 1px solid var(--dsw-alias-border-l1); background-color: var(--dsw-alias-bg-layer-1); } "
			+ ".dyn-theme-preview-empty { display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); font-size: 12px; } "
			+ ".dyn-theme-btn { padding: 6px 14px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); cursor: pointer; font-size: 13px; } "
			+ ".dyn-theme-btn:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); } "
			+ ".dyn-theme-btn:disabled { opacity: 0.5; cursor: not-allowed; } "
			+ ".dyn-theme-btn-primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); } "
			+ ".dyn-theme-controls { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); } "
			+ ".dyn-theme-slider { display: flex; align-items: center; gap: 10px; font-size: 12px; } "
			+ ".dyn-theme-slider-label { width: 76px; flex: none; color: var(--dsw-alias-label-primary); } "
			+ ".dyn-theme-slider input[type=range] { flex: 1; min-width: 0; accent-color: var(--dsw-alias-brand-primary); } "
			+ ".dyn-theme-slider-value { width: 48px; flex: none; text-align: right; color: var(--dsw-alias-label-secondary); } "
			+ ".dyn-theme-hint { font-size: 12px; color: var(--dsw-alias-label-secondary); } "
			+ ".dyn-theme-error { color: var(--dsw-alias-state-error-primary); } "
			+ ".dyn-theme-note { font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.7; }";

		// ---- plugin ----
		const inject = ["slots", "theme"];

		function apply(ctx) {
			// Plugin-level shared wallpaper state: survives settings-section remounts
			// (the settings panel unmounts inactive sections, which would otherwise
			// wipe component state and re-disable the remove button).
			let wallpaper = null;

			// Restore a persisted wallpaper on startup (web-host restart survival).
			const saved = loadSavedWallpaper();
			if (saved) {
				const wp = {
					url: saved.url,
					average: saved.average,
					brand: saved.brand,
					scrim: saved.scrim,
					opacity: saved.opacity,
					blur: saved.blur,
					cssTag: null,
					themeDispose: null,
				};
				wp.themeDispose = applyTokens(ctx.theme, buildTokens(wp.average, wp.brand, wp.scrim));
				refreshWallpaperCss(wp);
				if (wp.cssTag || wp.themeDispose) {
					wallpaper = wp;
				} else {
					clearSavedWallpaper();
				}
			}

			const pageCssTag = createStyleTag(PAGE_CSS);
			ctx.effect(() => () => {
				try { pageCssTag.remove(); } catch (e) { /* already removed */ }
				disposeWallpaper(wallpaper);
			}, "dsh-plugin-image-wallpaper: page css + wallpaper layers");

			function RangeControl(props) {
				return react.createElement("div", { className: "dyn-theme-slider" },
					react.createElement("span", { className: "dyn-theme-slider-label" }, props.label),
					react.createElement("input", {
						type: "range",
						min: String(props.min),
						max: String(props.max),
						step: String(props.step),
						value: String(props.value),
						onChange: (e) => props.onChange(parseFloat(e.target.value)),
					}),
					react.createElement("span", { className: "dyn-theme-slider-value" }, props.format(props.value)),
				);
			}

			function CustomThemePage() {
				const [phase, setPhase] = react.useState("idle");
				const [message, setMessage] = react.useState(wallpaper ? "当前壁纸已应用，可随时移除或更换" : "");
				const [previewUrl, setPreviewUrl] = react.useState(wallpaper ? wallpaper.url : "");
				const [active, setActive] = react.useState(wallpaper !== null);
				const [scrim, setScrim] = react.useState(wallpaper ? wallpaper.scrim : 0.3);
				const [opacity, setOpacity] = react.useState(wallpaper ? wallpaper.opacity : 1);
				const [blur, setBlur] = react.useState(wallpaper ? wallpaper.blur : 0);
				const fileRef = react.useRef(null);

				const updateWp = (patch) => {
					if (!wallpaper) return;
					for (const k in patch) {
						if (Object.prototype.hasOwnProperty.call(patch, k)) wallpaper[k] = patch[k];
					}
					wallpaper.themeDispose = applyTokens(ctx.theme, buildTokens(wallpaper.average, wallpaper.brand, wallpaper.scrim));
					refreshWallpaperCss(wallpaper);
					saveWallpaper(wallpaper);
				};

				const onScrim = (v) => { setScrim(v); updateWp({ scrim: v }); };
				const onOpacity = (v) => { setOpacity(v); updateWp({ opacity: v }); };
				const onBlur = (v) => { setBlur(v); updateWp({ blur: v }); };

				const onPick = (event) => {
					const input = event.target;
					const file = input && input.files && input.files[0];
					if (!file) return;
					input.value = "";
					if (!/^image\//.test(file.type || "")) {
						setPhase("error");
						setMessage("请选择图片文件（PNG / JPG / WebP / GIF）");
						return;
					}
					setPhase("working");
					setMessage("正在生成壁纸…");
					const format = file.type === "image/jpeg" || file.type === "image/jpg" ? "jpeg" : "png";
					const reader = new FileReader();
					reader.onload = () => {
						const dataUrl = String(reader.result);
						prepareWallpaper(dataUrl, format).then((w) => {
							const wp = applyWallpaper(ctx.theme, w);
							if (!wp) throw new Error("应用壁纸失败（浏览器不支持所需能力）");
							if (wallpaper) disposeWallpaper(wallpaper);
							wallpaper = wp;
							saveWallpaper(wallpaper);
							setPreviewUrl(wp.url);
							setScrim(wp.scrim);
							setOpacity(wp.opacity);
							setBlur(wp.blur);
							setActive(true);
							setPhase("idle");
							setMessage("已将该图片设为整页背景壁纸，可用下方滑杆微调");
						}).catch((err) => {
							setPhase("error");
							setMessage("无法处理图片：" + ((err && err.message) || String(err)));
						});
					};
					reader.onerror = () => {
						setPhase("error");
						setMessage("读取图片失败");
					};
					reader.readAsDataURL(file);
				};

				const onReset = () => {
					if (wallpaper) {
						disposeWallpaper(wallpaper);
						wallpaper = null;
					}
					clearSavedWallpaper();
					setActive(false);
					setPreviewUrl("");
					setScrim(0.3);
					setOpacity(1);
					setBlur(0);
					setPhase("idle");
					setMessage("已移除壁纸并恢复默认主题");
				};

				const preview = previewUrl
					? react.createElement("div", { className: "dyn-theme-preview", style: { backgroundImage: "url(\"" + previewUrl + "\")" } })
					: react.createElement("div", { className: "dyn-theme-preview dyn-theme-preview-empty" }, "未选择图片");

				const btnFg = currentBrandFg();
				const uploadBtn = react.createElement("button", {
					type: "button",
					className: "dyn-theme-btn dyn-theme-btn-primary",
					style: { color: btnFg },
					onClick: () => { if (fileRef.current) fileRef.current.click(); },
					disabled: phase === "working",
				}, phase === "working" ? "处理中…" : "选择图片作为壁纸");

				const resetBtn = react.createElement("button", {
					type: "button",
					className: "dyn-theme-btn",
					onClick: onReset,
					disabled: !active || phase === "working",
				}, "移除壁纸");

				const controls = active
					? react.createElement("div", { className: "dyn-theme-controls" },
						react.createElement(RangeControl, { label: "暗色遮罩", min: 0, max: 0.8, step: 0.05, value: scrim, onChange: onScrim, format: (v) => Math.round(v * 100) + "%" }),
						react.createElement(RangeControl, { label: "壁纸透明度", min: 0, max: 1, step: 0.05, value: opacity, onChange: onOpacity, format: (v) => Math.round(v * 100) + "%" }),
						react.createElement(RangeControl, { label: "模糊", min: 0, max: 40, step: 1, value: blur, onChange: onBlur, format: (v) => Math.round(v) + "px" }),
					)
					: null;

				const hint = message
					? react.createElement("div", { className: "dyn-theme-hint" + (phase === "error" ? " dyn-theme-error" : "") }, message)
					: null;

				return react.createElement("div", { className: "dyn-theme-page" },
					react.createElement("div", { className: "dyn-theme-row" }, preview),
					react.createElement("div", { className: "dyn-theme-row" }, uploadBtn, resetBtn),
					controls,
					hint,
					react.createElement("div", { className: "dyn-theme-note" },
						"上传任意图片后，将以整页壁纸（cover 铺满、固定背景）铺在页面底层，默认加 30% 暗色遮罩保证文字可读。可用滑杆实时调整遮罩强度、壁纸透明度和模糊程度；文字颜色会随遮罩强度自动适配。移除壁纸或停止插件后自动还原默认主题。"),
					react.createElement("input", {
						ref: fileRef,
						type: "file",
						accept: "image/*",
						style: { display: "none" },
						onChange: onPick,
					}),
				);
			}

			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "custom-theme",
				order: 30,
				label: "自定义主题",
			}, CustomThemePage));
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
