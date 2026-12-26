import { actorKey } from '../actor';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { webConversations, webMessages } from '../database/mysql-schema';
import { webQueries } from '../database/mysql-web';
import type { ConversationRecord, StoredMessage } from './conversation-repository';

const documents = <T>(rows: { document: unknown }[]) => rows.map(({ document }) => document as T);

export class WebConversationRepository {
  private readonly db;
  constructor(connection: Pool | PoolConnection) {
    this.db = webQueries(connection);
  }

  async list(projectId: string, pageId: string, limit: number, offset = 0) {
    return documents<ConversationRecord>(
      await this.db
        .select({ document: webConversations.document })
        .from(webConversations)
        .where(
          and(
            eq(webConversations.actorKey, actorKey()),
            eq(webConversations.projectId, projectId),
            eq(webConversations.pageId, pageId),
          ),
        )
        .orderBy(desc(webConversations.updatedAt), desc(webConversations.id))
        .limit(limit)
        .offset(offset),
    );
  }

  async get(id: string, lock = false) {
    const query = this.db
      .select({ document: webConversations.document })
      .from(webConversations)
      .where(
        and(
          eq(webConversations.actorKey, actorKey()),
          eq(webConversations.scope, 'page'),
          eq(webConversations.id, id),
        ),
      );
    return (await (lock ? query.for('update') : query))[0]?.document as
      ConversationRecord | undefined;
  }

  async insert(conversation: ConversationRecord) {
    await this.db.insert(webConversations).values({
      id: conversation.id,
      actorKey: actorKey(),
      projectId: conversation.projectId,
      pageId: conversation.pageId,
      updatedAt: conversation.updatedAt,
      document: conversation,
    });
  }

  async touch(conversation: ConversationRecord) {
    await this.db
      .update(webConversations)
      .set({
        updatedAt: conversation.updatedAt,
        document: conversation,
      })
      .where(
        and(eq(webConversations.actorKey, actorKey()), eq(webConversations.id, conversation.id)),
      );
  }

  async listMessages(id: string, after: number, limit: number) {
    return documents<StoredMessage>(
      await this.db
        .select({ document: webMessages.document })
        .from(webMessages)
        .innerJoin(
          webConversations,
          and(
            eq(webConversations.id, webMessages.conversationId),
            eq(webConversations.actorKey, actorKey()),
          ),
        )
        .where(and(eq(webMessages.conversationId, id), gt(webMessages.sequence, after)))
        .orderBy(webMessages.sequence)
        .limit(limit),
    );
  }

  async listRecentMessages(id: string, limit: number, beforeSequence?: number) {
    return documents<StoredMessage>(
      await this.db
        .select({ document: webMessages.document })
        .from(webMessages)
        .innerJoin(
          webConversations,
          and(
            eq(webConversations.id, webMessages.conversationId),
            eq(webConversations.actorKey, actorKey()),
          ),
        )
        .where(
          and(
            eq(webMessages.conversationId, id),
            beforeSequence === undefined ? undefined : lt(webMessages.sequence, beforeSequence),
          ),
        )
        .orderBy(desc(webMessages.sequence))
        .limit(limit),
    ).reverse();
  }

  async findMessage(id: string) {
    return (
      await this.db
        .select({ document: webMessages.document })
        .from(webMessages)
        .innerJoin(
          webConversations,
          and(
            eq(webConversations.id, webMessages.conversationId),
            eq(webConversations.actorKey, actorKey()),
          ),
        )
        .where(eq(webMessages.id, id))
    )[0]?.document as StoredMessage | undefined;
  }

  async findAssistant(runId: string) {
    return (
      await this.db
        .select({ document: webMessages.document })
        .from(webMessages)
        .innerJoin(
          webConversations,
          and(
            eq(webConversations.id, webMessages.conversationId),
            eq(webConversations.actorKey, actorKey()),
          ),
        )
        .where(and(eq(webMessages.runId, runId), eq(webMessages.role, 'assistant')))
    )[0]?.document as StoredMessage | undefined;
  }

  async nextSequence(id: string): Promise<number> {
    const [row] = await this.db
      .select({ sequence: webMessages.sequence })
      .from(webMessages)
      .innerJoin(
        webConversations,
        and(
          eq(webConversations.id, webMessages.conversationId),
          eq(webConversations.actorKey, actorKey()),
        ),
      )
      .where(eq(webMessages.conversationId, id))
      .orderBy(desc(webMessages.sequence))
      .limit(1);
    return (row?.sequence ?? 0) + 1;
  }

  async append(message: StoredMessage) {
    await this.db.insert(webMessages).values({
      id: message.messageId,
      conversationId: message.conversationId,
      runId: message.runId!,
      role: message.role,
      sequence: message.sequence,
      document: message,
    });
    return message;
  }

  async replace(message: StoredMessage) {
    await this.db
      .update(webMessages)
      .set({ document: message })
      .where(eq(webMessages.id, message.messageId));
    return message;
  }
}
