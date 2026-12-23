import { formatQuestion } from './format-question';
import { MessageMarkdown } from './message-markdown';

// Only group consecutive lettered choices. Other Markdown stays intact.
const splitChoices = (text: string) => {
  if (text.includes('```') || text.includes('~~~')) return;
  const lines = text.split('\n');
  const choice = /^\s*([A-Z])[.．、：:）)]\s*(\S.*)$/;
  const start = lines.findIndex((line) => choice.exec(line)?.[1] === 'A');
  if (start < 0) return;
  const options = [];
  let end = start;
  for (const line of lines.slice(start)) {
    if (!line.trim()) {
      end++;
      continue;
    }
    const match = choice.exec(line);
    if (!match || match[1] !== String.fromCharCode(65 + options.length)) break;
    options.push({ letter: match[1], description: match[2] });
    end++;
  }
  if (options.length < 2) return;
  return {
    intro: lines.slice(0, start).join('\n').trim(),
    options,
    after: lines.slice(end).join('\n').trim(),
  };
};

export const ClarificationContent = ({ question }: { question: string }) => {
  const text = formatQuestion(question);
  const parts = splitChoices(text);
  if (!parts) return <MessageMarkdown content={text} />;
  return (
    <div className='min-w-0 space-y-3'>
      {parts.intro && <MessageMarkdown content={parts.intro} />}
      <ol className='space-y-2' aria-label='可选方案'>
        {parts.options.map(({ letter, description }) => (
          <li
            key={letter}
            className='flex min-w-0 items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3'
          >
            <span className='inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary'>
              {letter}
            </span>
            <MessageMarkdown content={description} />
          </li>
        ))}
      </ol>
      {parts.after && (
        <div className='text-muted-foreground'>
          <MessageMarkdown content={parts.after} />
        </div>
      )}
    </div>
  );
};
