import { useEditorStore } from '../../session/editor-context';

export const useTargetSelection = () => useEditorStore((state) => state.targetSelection);
