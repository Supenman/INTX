import { translateOpencutText } from "@/lib/opencut/i18n";
import { DraggableItem } from "@/lib/opencut/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/lib/opencut/components/editor/panels/assets/views/base-panel";
import { useEditor } from "@/lib/opencut/editor/use-editor";
import { DEFAULTS } from "@/lib/opencut/timeline/defaults";
import { buildTextElement } from "@/lib/opencut/timeline/element-utils";
import type { MediaTime } from "@/lib/opencut/wasm";

export function TextView() {
	const editor = useEditor();

	const handleAddToTimeline = ({ currentTime }: { currentTime: MediaTime }) => {
		const activeScene = editor.scenes.getActiveScene();
		if (!activeScene) return;

		const element = buildTextElement({
			raw: DEFAULTS.text.element,
			startTime: currentTime,
		});

		editor.timeline.insertElement({
			element,
			placement: { mode: "auto" },
		});
	};

	return (
		<PanelView title={translateOpencutText("Text")}>
			<DraggableItem
				name={translateOpencutText("Default text")}
				preview={
					<div className="bg-accent flex size-full items-center justify-center rounded">
						<span className="text-xs select-none">{translateOpencutText("Default text")}</span>
					</div>
				}
				dragData={{
					id: "temp-text-id",
					type: DEFAULTS.text.element.type,
					name: DEFAULTS.text.element.name,
					content: "Default text",
				}}
				aspectRatio={1}
				onAddToTimeline={handleAddToTimeline}
				shouldShowLabel={false}
			/>
		</PanelView>
	);
}
