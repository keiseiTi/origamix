import type { RuntimeObservation } from '@origamix/runtime';
import type { PagePreviewSnapshot } from '@origamix/shared';
import { parsePreviewObservation } from '@/preview/observation-protocol';

export type ObservationLog = { records: RuntimeObservation[]; dropped: number };
export const appendObservation = (
  current: ObservationLog,
  record: RuntimeObservation,
  gap: number,
): ObservationLog => {
  // The validated field lengths bound each entry by a fixed worst-case JSON size.
  const records = [...current.records, record];
  const excess = Math.max(0, records.length - 100);
  if (excess) {
    // Preserve the latest render status while keeping intervening records for trace checks.
    const preserveFirst =
      records[0]?.kind === 'render' &&
      !records.some((entry, index) => index > 0 && entry.kind === 'render');
    records.splice(preserveFirst ? 1 : 0, excess);
  }
  return { records, dropped: current.dropped + gap + excess };
};

// Sequence numbers belong to a single port. Invalid messages never advance the cursor.
export const createObservationReader = () => {
  let lastSequence = 0;
  let runtimeSessionId: string | undefined;
  return (data: unknown, snapshot: PagePreviewSnapshot) => {
    const record = parsePreviewObservation(data, snapshot.snapshotId);
    if (
      !record ||
      (runtimeSessionId && record.runtimeSessionId !== runtimeSessionId) ||
      record.sequence <= lastSequence
    )
      return;
    if (
      record.kind === 'flow' &&
      (!Object.hasOwn(snapshot.schema.elements, record.elementId) ||
        !Object.hasOwn(snapshot.schema.flows, record.flowId))
    )
      return;
    runtimeSessionId = record.runtimeSessionId;
    const gap = record.sequence - lastSequence - 1;
    lastSequence = record.sequence;
    return { record, gap };
  };
};
