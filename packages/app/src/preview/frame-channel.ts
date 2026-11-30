import { isPreviewToHostMessage, type PreviewIdentity } from './protocol';

export const readPreviewFrameMessage = (
  event: MessageEvent<unknown>,
  frame: HTMLIFrameElement | null,
  { projectId, pageId }: PreviewIdentity,
) => {
  const data = event.data;
  if (
    !frame?.contentWindow ||
    event.source !== frame.contentWindow ||
    event.origin !== 'null' ||
    !isPreviewToHostMessage(data) ||
    data.projectId !== projectId ||
    data.pageId !== pageId
  )
    return;
  return data;
};

export const acceptPreviewPort = (event: MessageEvent, current: MessagePort | null) =>
  !current && event.ports.length === 1 ? event.ports[0] : undefined;

export const closePreviewPort = (port: { current: MessagePort | null }): void => {
  port.current?.close();
  port.current = null;
};
