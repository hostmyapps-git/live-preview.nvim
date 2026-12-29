let mermaidInitialized = false;

function normalizeIconPack(pack) {
	for (const icon of Object.values(pack.icons || pack)) {
		if (typeof icon?.body !== "string") continue;
		const svg = icon.body.trim().match(/^<svg\b([^>]*)>([\s\S]*)<\/svg>$/i);
		if (!svg) continue;

		// Iconify expects SVG contents and numeric dimensions, without an outer viewport.
		const [, attributes, body] = svg;
		const viewBox = attributes.match(/\bviewBox\s*=\s*(["'])(.*?)\1/i)?.[2] || icon.viewBox;
		const bounds = viewBox?.trim().split(/[\s,]+/).map(Number);
		if (bounds?.length === 4 && bounds.every(Number.isFinite) && bounds[2] > 0 && bounds[3] > 0) {
			const [x, y, width, height] = bounds;
			icon.width = width;
			icon.height = height;
			icon.body = x || y ? `<g transform="translate(${-x} ${-y})">${body}</g>` : body;
		} else {
			icon.body = body;
		}
	}
	return pack;
}

export async function loadMermaidIconPacks(cfg) {
	const packs = [];
	const added = new Set();
	console.group("🧩 Mermaid Iconpack Loader");
	// 1️⃣Local iconpacks → fetch 
	for (const json of cfg.mermaid?.iconsets || []) {
		if (!json.path) continue;
		if (added.has(json.name)) {
			console.log(`⏭️ Skipping duplicate (already added): ${json.name}`);
			continue;
		}
		// identify abolute pathes (~ oder /Users/) vs. /iconpacks/
		const isExternalPath = json.path.startsWith("~") || json.path.startsWith("/") && !json.path.startsWith("/iconpacks/");
		if (isExternalPath) {
			console.warn(`⚠️ Skipping external path (should be inlined): ${json.path}`);
			continue;
		}
		console.log("🌐 Fetching iconpack from", json.path);
		added.add(json.name);
		packs.push({
			name: json.name,
			loader: async () => {
				try {
					const res = await fetch(json.path);
					if (!res.ok) throw new Error(`HTTP ${res.status}`);
					const data = await res.json();
					console.log(`✅ Loaded ${json.name}:`, Object.keys(data.icons || data).length, "icons");
					return normalizeIconPack(data);
				} catch (err) {
					console.error(`❌ Failed to load iconpack ${json.name}:`, err);
					return {};
				}
			}
		});
	}
	// 2️⃣ Inline-Iconpacks aus cfg._inlined_iconsets
	for (const inline of cfg._inlined_iconsets || []) {
		if (inline.section !== "mermaid") continue;
		if (added.has(inline.name)) {
			console.log(`⏭️ Skipping duplicate inline pack: ${inline.name}`);
			continue;
		}
		console.log("📦 Using inlined iconpack:", inline.name);
		try {
			const parsed = normalizeIconPack(JSON.parse(inline.content));
			const iconCount = Object.keys(parsed.icons || parsed).length;
			console.log(`✅ Parsed inline pack "${inline.name}" with ${iconCount} icons`);
			packs.push({
				name: inline.name,
				loader: async () => parsed
			});
			added.add(inline.name);
		} catch (err) {
			console.error(`❌ Failed to parse inline iconpack "${inline.name}":`, err);
		}
	}
	console.groupEnd();
	// 3️⃣ register
	try {
		console.log(packs);
		window.mermaid.registerIconPacks(packs);
		console.log("🔗 Mermaid Iconpacks registered:", packs.map(p => p.name));
	} catch (err) {
		console.warn("[loadMermaidIconPacks] Failed to register icon packs:", err);
	}
}

export async function renderMermaidBlocks(format) {
	let mermaidBlocks = [];

	if (format === "markdown") {
		mermaidBlocks = document.querySelectorAll("code.language-mermaid");
	} else if (format === "textile") {
		mermaidBlocks = document.querySelectorAll("code.mermaid");
		console.log("mermaidBlocks:",mermaidBlocks);
	}

	// Convert all code blocks into .mermaid containers
	mermaidBlocks.forEach(block => {
		const source = block.textContent;
		const container = document.createElement("div");
		container.classList.add("mermaid");
		container.textContent = source;
		block.parentElement.replaceWith(container);
	});

	// Initialize Mermaid once
	if (!mermaidInitialized) {
		mermaid.initialize({ startOnLoad: false });
		mermaidInitialized = true;
	}

	// Render and attach buttons once rendering is done
	for (const container of document.querySelectorAll(".mermaid")){
		try {
			await mermaid.init(undefined, container);
			console.log("✅ Mermaid diagram rendered");
		} catch (err) {
			console.error("[renderMermaidBlocks] Mermaid rendering failed:", err);
			container.innerHTML = `<div class="error"><strong>Mermaid Error:</strong><br>${err.message || err}</div>`;

		}
	}
}
