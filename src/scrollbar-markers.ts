import { StateEffect } from "@codemirror/state";
import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { sentenceRanges } from "./sentence-detection";
import { MusicalTextSettings } from "./types";

export const refreshScrollbarMarkers = StateEffect.define<null>();

const categoryByClass = {
	"sh-mini": 0,
	"sh-short": 1,
	"sh-medium": 2,
	"sh-long": 3,
};

export function scrollbarMarkers(settingsFor: (view: EditorView) => MusicalTextSettings | null) {
	return ViewPlugin.fromClass(class {
		private track: HTMLElement | undefined;
		private lines = new Map<number, number>();
		private colors: string[] = [];

		constructor(view: EditorView) {
			this.refresh(view);
		}

		update(update: ViewUpdate) {
			if (
				update.docChanged ||
				update.transactions.some((tr) => tr.effects.some((effect) => effect.is(refreshScrollbarMarkers)))
			) {
				this.refresh(update.view);
			} else if (update.geometryChanged) {
				this.measure(update.view);
			}
		}

		private refresh(view: EditorView) {
			const settings = settingsFor(view);
			this.lines.clear();
			if (!settings) {
				this.destroy();
				return;
			}

			const doc = view.state.doc;
			for (const { from, className } of sentenceRanges(doc.toString(), settings)) {
				const lineStart = doc.lineAt(from).from;
				const category = categoryByClass[className];
				this.lines.set(lineStart, Math.max(category, this.lines.get(lineStart) ?? 0));
			}

			this.colors = [
				settings.miniSentenceColor,
				settings.shortSentenceColor,
				settings.mediumSentenceColor,
				settings.longSentenceColor,
			];
			this.track ??= view.dom.createDiv({
				cls: "musical-text-scrollbar-markers",
				attr: { "aria-hidden": "true" },
			});
			this.measure(view);
		}

		private measure(view: EditorView) {
			const track = this.track;
			if (!track) return;
			view.requestMeasure({
				key: this,
				read: () => {
					const scroll = view.scrollDOM;
					const height = scroll.clientHeight;
					const slots = Math.floor(height / 2);
					const ticks = new Map<number, number>();
					if (slots > 0 && scroll.scrollHeight > height) {
						const contentHeight = Math.max(1, view.contentHeight);
						for (const [from, category] of this.lines) {
							const fraction = view.lineBlockAt(from).top / contentHeight;
							const slot = Math.min(slots - 1, Math.max(0, Math.floor(fraction * slots)));
							ticks.set(slot, Math.max(category, ticks.get(slot) ?? 0));
						}
					}
					return {
						height,
						top: scroll.offsetTop,
						scrollbarWidth: scroll.offsetWidth - scroll.clientWidth,
						ticks,
					};
				},
				write: ({ height, top, scrollbarWidth, ticks }) => {
					if (this.track !== track) return;
					track.style.setProperty("--musical-text-scrollbar-width", `${scrollbarWidth}px`);
					track.style.top = `${top}px`;
					track.style.height = `${height}px`;
					const markers = track.ownerDocument.createDocumentFragment();
					const fillGaps = settingsFor(view)?.fillScrollbarGaps;
					const entries = Array.from(ticks);
					let nextTop = 0;
					for (let index = 0; index < entries.length; index++) {
						const [slot, category] = entries[index];
						// Each slot is two pixels tall, so its center is 2 * slot + 1.
						const start = fillGaps && index > 0 ? nextTop : slot * 2;
						nextTop = fillGaps && index + 1 < entries.length
							? slot + entries[index + 1][0] + 1
							: slot * 2 + 2;
						const tick = track.ownerDocument.createElement("div");
						tick.className = "musical-text-scrollbar-tick";
						tick.style.top = `${start}px`;
						tick.style.height = `${nextTop - start}px`;
						tick.style.backgroundColor = this.colors[category];
						markers.appendChild(tick);
					}
					track.replaceChildren(markers);
				},
			});
		}

		destroy() {
			this.track?.remove();
			this.track = undefined;
		}
	});
}
