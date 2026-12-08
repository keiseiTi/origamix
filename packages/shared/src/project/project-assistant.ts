import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';

const text = Type.String({ minLength: 1, maxLength: 4000 });
const strict = { additionalProperties: false };

export const ProjectAssistantRequestSchema = Type.Object(
  {
    projectId: Type.String({ pattern: '^project_[A-Za-z0-9_-]+$', maxLength: 128 }),
    message: text,
    history: Type.Array(
      Type.Object(
        {
          role: Type.Union([Type.Literal('user'), Type.Literal('assistant')]),
          text,
        },
        strict,
      ),
      { maxItems: 8 },
    ),
  },
  strict,
);

export const ProjectAssistantResultSchema = Type.Object(
  {
    text,
    actions: Type.Optional(
      Type.Array(
        Type.Union([
          Type.Object({ kind: Type.Literal('layout') }, strict),
          Type.Object(
            {
              kind: Type.Literal('page'),
              pageId: Type.String({ pattern: '^page_[A-Za-z0-9_-]+$', maxLength: 128 }),
            },
            strict,
          ),
        ]),
        { maxItems: 5 },
      ),
    ),
  },
  strict,
);

export type ProjectAssistantRequest = Static<typeof ProjectAssistantRequestSchema>;
export type ProjectAssistantResult = Static<typeof ProjectAssistantResultSchema>;

export const isProjectAssistantResult = (value: unknown): value is ProjectAssistantResult =>
  Check(ProjectAssistantResultSchema, value) && Boolean(value.text.trim());
