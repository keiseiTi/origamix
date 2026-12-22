import type { ApplicationDatabase } from '@/database/database';
import { projects, pages } from '@/database/schema';

export const seedProject = (
  database: ApplicationDatabase,
  project: Pick<typeof projects.$inferInsert, 'projectId' | 'path' | 'name'>,
  children: Pick<typeof pages.$inferInsert, 'pageId' | 'slug' | 'name'>[] = [],
) => {
  const now = new Date().toISOString();
  const { id } = database.orm
    .insert(projects)
    .values({ ...project, createdAt: now, lastOpenedAt: now })
    .returning({ id: projects.id })
    .get();
  for (const child of children)
    database.orm
      .insert(pages)
      .values({
        ...child,
        projectId: id,
        relativePath: 'pages/' + child.slug,
        createdAt: now,
        updatedAt: now,
      })
      .run();
};
